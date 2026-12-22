import { and, asc, desc, eq, gte, ilike, lt, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db, type Transaction } from "@/lib/db";
import { inventory, inventoryMovements, staff, suppliers } from "@/lib/db/schema";
import { UserError } from "@/lib/action-result";
import { addDays, rangeToUtc } from "@/lib/dates";
import { EXPIRY_WARNING_DAYS, formatStock, isCorrection, isStockIn, MOVEMENT_TYPES } from "@/lib/inventory";
import { movementTypeLabels } from "@/lib/labels";
import { formatQuantity, money, toDb } from "@/lib/money";
import { optionalAmount, optionalDate, optionalEmail, optionalPhone, optionalText, optionalUuid, requiredText, stockLevel, stockQuantity } from "@/lib/validation";
import { escapeLike } from "@/lib/search-query";
import { audit, diff, type Actor } from "./audit";
import { hasWords } from "./matching";
import { notifyStaff } from "./notifications";
import { claimSubmission } from "./submissions";

/* -------------------------------------------------------------- validation */

const itemShape = {
  name: requiredText(150, "Enter the item name"),
  category: requiredText(80, "Enter a category"),
  sku: optionalText(60),
  unit: requiredText(30, "Enter the unit, such as box or piece"),
  minStock: stockLevel(),
  purchasePrice: optionalAmount(),
  supplierId: optionalUuid(),
  expiryDate: optionalDate(),
  location: optionalText(100),
  notes: optionalText(1000),
};

export const itemSchema = z.object(itemShape);
export type ItemInput = z.infer<typeof itemSchema>;

export const newItemSchema = z.object({ ...itemShape, openingStock: stockLevel() });
export type NewItemInput = z.infer<typeof newItemSchema>;

export const movementSchema = z
  .object({
    type: z.enum(MOVEMENT_TYPES),
    quantity: stockQuantity(),
    unitCost: optionalAmount(),
    supplierId: optionalUuid(),
    reference: optionalText(100),
    expiryDate: optionalDate(),
    notes: optionalText(500),
  })
  .superRefine((m, ctx) => {
    if (isCorrection(m.type) && !m.notes) ctx.addIssue({ code: "custom", path: ["notes"], message: "Say why the count is being corrected" });
  });
export type MovementInput = z.infer<typeof movementSchema>;

export const supplierSchema = z.object({
  name: requiredText(150, "Enter the supplier's name"),
  contactPerson: optionalText(100),
  phone: optionalPhone(),
  email: optionalEmail(),
  address: optionalText(300),
  notes: optionalText(1000),
});
export type SupplierInput = z.infer<typeof supplierSchema>;

/* ------------------------------------------------------------------ writes */

/** The name of a supplier that can be ordered from. */
export async function requireActiveSupplier(tx: Transaction, id: string): Promise<string> {
  const [row] = await tx.select({ name: suppliers.name }).from(suppliers).where(and(eq(suppliers.id, id), eq(suppliers.isActive, true)));
  if (!row) throw new UserError("Select an active supplier.", "supplierId");
  return row.name;
}

/** Column values from the form, in the form the database returns them (so unchanged values compare equal). */
function itemValues(input: ItemInput) {
  return {
    name: input.name,
    category: input.category,
    sku: input.sku,
    unit: input.unit,
    minStock: toDb(money(input.minStock)),
    purchasePrice: input.purchasePrice === null ? null : toDb(money(input.purchasePrice)),
    supplierId: input.supplierId,
    expiryDate: input.expiryDate,
    location: input.location,
    notes: input.notes,
  };
}

export async function createItem(actor: Actor, input: NewItemInput): Promise<{ id: string }> {
  return db.transaction(async (tx) => {
    if (input.supplierId) await requireActiveSupplier(tx, input.supplierId);
    const opening = money(input.openingStock);
    const [row] = await tx
      .insert(inventory)
      .values({ ...itemValues(input), currentStock: toDb(opening) })
      .returning({ id: inventory.id });
    // Opening stock is a movement too, so the history adds up to the stock on hand.
    if (opening.greaterThan(0)) {
      await tx.insert(inventoryMovements).values({ itemId: row.id, type: "adjustment_in", quantity: toDb(opening), balanceAfter: toDb(opening), notes: "Opening stock", createdById: actor.id });
    }
    await audit(tx, actor, {
      action: "inventory.create",
      entityType: "inventory",
      entityId: row.id,
      summary: `Added the inventory item ${input.name}${opening.greaterThan(0) ? ` with ${formatStock(opening, input.unit)} in stock` : ""}`,
    });
    return row;
  });
}

/** Edits an item's details; its stock changes only through movements. */
export async function updateItem(actor: Actor, id: string, input: ItemInput): Promise<void> {
  await db.transaction(async (tx) => {
    const [row] = await tx
      .select({
        name: inventory.name,
        category: inventory.category,
        sku: inventory.sku,
        unit: inventory.unit,
        minStock: inventory.minStock,
        purchasePrice: inventory.purchasePrice,
        supplierId: inventory.supplierId,
        expiryDate: inventory.expiryDate,
        location: inventory.location,
        notes: inventory.notes,
      })
      .from(inventory)
      .where(eq(inventory.id, id))
      .for("update");
    if (!row) throw new UserError("This item no longer exists.");
    if (input.supplierId && input.supplierId !== row.supplierId) await requireActiveSupplier(tx, input.supplierId);
    const after = itemValues(input);
    const changes = diff(row, after);
    if (!Object.keys(changes).length) return;
    await tx.update(inventory).set(after).where(eq(inventory.id, id));
    await audit(tx, actor, { action: "inventory.update", entityType: "inventory", entityId: id, summary: `Updated the inventory item ${input.name}`, changes });
  });
}

/** Inactive items leave the stock lists and alerts; their history stays. */
export async function setItemActive(actor: Actor, id: string, active: boolean): Promise<void> {
  await db.transaction(async (tx) => {
    const [row] = await tx.update(inventory).set({ isActive: active }).where(eq(inventory.id, id)).returning({ name: inventory.name });
    if (!row) throw new UserError("This item no longer exists.");
    await audit(tx, actor, {
      action: active ? "inventory.reactivate" : "inventory.deactivate",
      entityType: "inventory",
      entityId: id,
      summary: `${active ? "Reactivated" : "Deactivated"} the inventory item ${row.name}`,
    });
  });
}

/**
 * Adds or removes stock and records the movement with the balance after it. Removing more than is in
 * stock is refused: the count has to be corrected first, with a reason, so stock never goes negative.
 */
export async function recordMovement(actor: Actor, itemId: string, input: MovementInput, today: string, submissionId: string): Promise<{ balance: string; unit: string }> {
  return db.transaction(async (tx) => {
    await claimSubmission(tx, submissionId);
    const [item] = await tx
      .select({ name: inventory.name, unit: inventory.unit, isActive: inventory.isActive, currentStock: inventory.currentStock, minStock: inventory.minStock, expiryDate: inventory.expiryDate })
      .from(inventory)
      .where(eq(inventory.id, itemId))
      .for("update");
    if (!item) throw new UserError("This item no longer exists.");
    if (!item.isActive) throw new UserError(`${item.name} is inactive. Reactivate it before recording stock.`);

    const purchase = input.type === "purchase";
    if (purchase && input.supplierId) await requireActiveSupplier(tx, input.supplierId);
    const before = money(item.currentStock);
    const quantity = money(input.quantity);
    const change = isStockIn(input.type) ? quantity : quantity.negated();
    const balance = before.plus(change);
    if (balance.isNegative()) {
      throw new UserError(`Only ${formatStock(before, item.unit)} of ${item.name} in stock. If the shelf count is different, record a count correction first.`, "quantity");
    }

    await tx.insert(inventoryMovements).values({
      itemId,
      type: input.type,
      quantity: toDb(change),
      balanceAfter: toDb(balance),
      unitCost: purchase && input.unitCost ? toDb(money(input.unitCost)) : null,
      supplierId: purchase ? input.supplierId : null,
      reference: input.reference,
      expiryDate: purchase ? input.expiryDate : null,
      notes: input.notes,
      createdById: actor.id,
    });

    const update: Partial<typeof inventory.$inferInsert> = { currentStock: toDb(balance) };
    if (purchase) {
      update.lastPurchaseDate = today;
      if (input.unitCost) update.purchasePrice = toDb(money(input.unitCost));
      if (input.supplierId) update.supplierId = input.supplierId;
      // The item's expiry date is the earliest among the stock on hand.
      if (input.expiryDate && (before.isZero() || !item.expiryDate || input.expiryDate < item.expiryDate)) update.expiryDate = input.expiryDate;
    }
    await tx.update(inventory).set(update).where(eq(inventory.id, itemId));

    await audit(tx, actor, {
      action: "inventory.movement",
      entityType: "inventory",
      entityId: itemId,
      summary: `${movementTypeLabels[input.type]}: ${change.isNegative() ? "-" : "+"}${formatStock(quantity, item.unit)} of ${item.name}, ${formatQuantity(balance)} left`,
    });

    // Alert when stock falls to its minimum, rather than waiting for the daily check.
    const min = money(item.minStock);
    if (min.greaterThan(0) && balance.lessThanOrEqualTo(min) && before.greaterThan(min)) {
      await notifyStaff(tx, "low_stock", {
        title: `Low stock: ${item.name}`,
        body: `${formatStock(balance, item.unit)} left.`,
        link: `/inventory/${itemId}`,
        dedupeKey: `low_stock:${itemId}:${today}`,
      });
    }
    return { balance: toDb(balance), unit: item.unit };
  });
}

export async function saveSupplier(actor: Actor, id: string | null, input: SupplierInput): Promise<{ id: string }> {
  return db.transaction(async (tx) => {
    if (id === null) {
      const [row] = await tx.insert(suppliers).values(input).returning({ id: suppliers.id });
      await audit(tx, actor, { action: "supplier.create", entityType: "supplier", entityId: row.id, summary: `Added the supplier ${input.name}` });
      return row;
    }
    const [row] = await tx
      .select({ name: suppliers.name, contactPerson: suppliers.contactPerson, phone: suppliers.phone, email: suppliers.email, address: suppliers.address, notes: suppliers.notes })
      .from(suppliers)
      .where(eq(suppliers.id, id))
      .for("update");
    if (!row) throw new UserError("This supplier no longer exists.");
    const changes = diff(row, input);
    if (Object.keys(changes).length) {
      await tx.update(suppliers).set(input).where(eq(suppliers.id, id));
      await audit(tx, actor, { action: "supplier.update", entityType: "supplier", entityId: id, summary: `Updated the supplier ${input.name}`, changes });
    }
    return { id };
  });
}

export async function setSupplierActive(actor: Actor, id: string, active: boolean): Promise<void> {
  await db.transaction(async (tx) => {
    const [row] = await tx.update(suppliers).set({ isActive: active }).where(eq(suppliers.id, id)).returning({ name: suppliers.name });
    if (!row) throw new UserError("This supplier no longer exists.");
    await audit(tx, actor, {
      action: active ? "supplier.reactivate" : "supplier.deactivate",
      entityType: "supplier",
      entityId: id,
      summary: `${active ? "Reactivated" : "Deactivated"} the supplier ${row.name}`,
    });
  });
}

/* ------------------------------------------------------------------- reads */

export const INVENTORY_PAGE_SIZE = 50;
export const ITEM_VIEWS = ["reorder", "expiry", "inactive"] as const;
export type ItemView = (typeof ITEM_VIEWS)[number];

const needsReorder = sql`${inventory.minStock} > 0 and ${inventory.currentStock} <= ${inventory.minStock}`;
const expiresBy = (date: string) => sql`${inventory.currentStock} > 0 and ${inventory.expiryDate} <= ${date}`;

export type ItemFilters = { q?: string; category?: string; view?: ItemView; supplierId?: string; page: number };

export async function listItems(filters: ItemFilters, today: string) {
  const conditions: SQL[] = [eq(inventory.isActive, filters.view !== "inactive")];
  if (filters.view === "reorder") conditions.push(needsReorder);
  if (filters.view === "expiry") conditions.push(expiresBy(addDays(today, EXPIRY_WARNING_DAYS)));
  if (filters.q) {
    const like = `%${escapeLike(filters.q)}%`;
    conditions.push(or(hasWords(inventory.name, filters.q), ilike(inventory.sku, like), hasWords(inventory.category, filters.q))!);
  }
  if (filters.category) conditions.push(eq(inventory.category, filters.category));
  if (filters.supplierId) conditions.push(eq(inventory.supplierId, filters.supplierId));
  const where = and(...conditions);
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        id: inventory.id,
        name: inventory.name,
        category: inventory.category,
        sku: inventory.sku,
        unit: inventory.unit,
        currentStock: inventory.currentStock,
        minStock: inventory.minStock,
        purchasePrice: inventory.purchasePrice,
        supplierId: inventory.supplierId,
        supplierName: suppliers.name,
        lastPurchaseDate: inventory.lastPurchaseDate,
        expiryDate: inventory.expiryDate,
        location: inventory.location,
        isActive: inventory.isActive,
      })
      .from(inventory)
      .leftJoin(suppliers, eq(suppliers.id, inventory.supplierId))
      .where(where)
      // Expiry view: soonest first. Otherwise alphabetical.
      .orderBy(...(filters.view === "expiry" ? [asc(inventory.expiryDate), asc(inventory.name)] : [asc(inventory.name)]))
      .limit(INVENTORY_PAGE_SIZE)
      .offset((filters.page - 1) * INVENTORY_PAGE_SIZE),
    db.select({ total: sql<number>`count(*)::int` }).from(inventory).where(where),
  ]);
  return { rows, total };
}

export type InventoryRow = Awaited<ReturnType<typeof listItems>>["rows"][number];

/** Counts for the summary cards; the stock value uses each item's last purchase price. */
export async function inventorySummary(today: string) {
  const soon = addDays(today, EXPIRY_WARNING_DAYS);
  const [row] = await db
    .select({
      items: sql<number>`count(*)::int`,
      reorder: sql<number>`count(*) filter (where ${needsReorder})::int`,
      outOfStock: sql<number>`count(*) filter (where ${needsReorder} and ${inventory.currentStock} = 0)::int`,
      expiring: sql<number>`count(*) filter (where ${expiresBy(soon)} and ${inventory.expiryDate} >= ${today})::int`,
      expired: sql<number>`count(*) filter (where ${expiresBy(today)} and ${inventory.expiryDate} < ${today})::int`,
      stockValue: sql<string>`coalesce(sum(${inventory.currentStock} * ${inventory.purchasePrice}), 0)::numeric(14, 2)::text`,
      unpriced: sql<number>`count(*) filter (where ${inventory.purchasePrice} is null and ${inventory.currentStock} > 0)::int`,
    })
    .from(inventory)
    .where(eq(inventory.isActive, true));
  return row;
}

export async function listCategories(): Promise<string[]> {
  const rows = await db.selectDistinct({ category: inventory.category }).from(inventory).orderBy(asc(inventory.category));
  return rows.map((r) => r.category);
}

export async function getItem(id: string) {
  const [row] = await db
    .select({
      id: inventory.id,
      name: inventory.name,
      category: inventory.category,
      sku: inventory.sku,
      unit: inventory.unit,
      currentStock: inventory.currentStock,
      minStock: inventory.minStock,
      purchasePrice: inventory.purchasePrice,
      supplierId: inventory.supplierId,
      supplierName: suppliers.name,
      supplierPhone: suppliers.phone,
      lastPurchaseDate: inventory.lastPurchaseDate,
      expiryDate: inventory.expiryDate,
      location: inventory.location,
      notes: inventory.notes,
      isActive: inventory.isActive,
      createdAt: inventory.createdAt,
    })
    .from(inventory)
    .leftJoin(suppliers, eq(suppliers.id, inventory.supplierId))
    .where(eq(inventory.id, id));
  return row ?? null;
}

export type InventoryItem = NonNullable<Awaited<ReturnType<typeof getItem>>>;

const movementColumns = {
  id: inventoryMovements.id,
  at: inventoryMovements.createdAt,
  type: inventoryMovements.type,
  quantity: inventoryMovements.quantity,
  balanceAfter: inventoryMovements.balanceAfter,
  unitCost: inventoryMovements.unitCost,
  supplierName: suppliers.name,
  reference: inventoryMovements.reference,
  expiryDate: inventoryMovements.expiryDate,
  notes: inventoryMovements.notes,
  byName: staff.fullName,
  itemId: inventory.id,
  itemName: inventory.name,
  unit: inventory.unit,
};

export type MovementFilters = { itemId?: string; q?: string; type?: (typeof MOVEMENT_TYPES)[number]; from?: string; to?: string; page: number };

export async function listMovements(filters: MovementFilters, timeZone: string) {
  const conditions: SQL[] = [];
  if (filters.itemId) conditions.push(eq(inventoryMovements.itemId, filters.itemId));
  if (filters.q) conditions.push(hasWords(inventory.name, filters.q));
  if (filters.type) conditions.push(eq(inventoryMovements.type, filters.type));
  if (filters.from) conditions.push(gte(inventoryMovements.createdAt, rangeToUtc(filters.from, filters.from, timeZone).start));
  if (filters.to) conditions.push(lt(inventoryMovements.createdAt, rangeToUtc(filters.to, filters.to, timeZone).end));
  const where = conditions.length ? and(...conditions) : undefined;
  const [rows, [{ total }]] = await Promise.all([
    db
      .select(movementColumns)
      .from(inventoryMovements)
      .innerJoin(inventory, eq(inventory.id, inventoryMovements.itemId))
      .leftJoin(suppliers, eq(suppliers.id, inventoryMovements.supplierId))
      .leftJoin(staff, eq(staff.id, inventoryMovements.createdById))
      .where(where)
      .orderBy(desc(inventoryMovements.createdAt), desc(inventoryMovements.id))
      .limit(INVENTORY_PAGE_SIZE)
      .offset((filters.page - 1) * INVENTORY_PAGE_SIZE),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(inventoryMovements)
      .innerJoin(inventory, eq(inventory.id, inventoryMovements.itemId))
      .where(where),
  ]);
  return { rows, total };
}

export type MovementRow = Awaited<ReturnType<typeof listMovements>>["rows"][number];

export async function listSuppliers() {
  return db
    .select({
      id: suppliers.id,
      name: suppliers.name,
      contactPerson: suppliers.contactPerson,
      phone: suppliers.phone,
      email: suppliers.email,
      address: suppliers.address,
      notes: suppliers.notes,
      isActive: suppliers.isActive,
      itemCount: db.$count(inventory, and(eq(inventory.supplierId, suppliers.id), eq(inventory.isActive, true))),
    })
    .from(suppliers)
    .orderBy(desc(suppliers.isActive), asc(suppliers.name));
}

export type SupplierRow = Awaited<ReturnType<typeof listSuppliers>>[number];

export async function listSupplierOptions(): Promise<{ id: string; name: string }[]> {
  return db.select({ id: suppliers.id, name: suppliers.name }).from(suppliers).where(eq(suppliers.isActive, true)).orderBy(asc(suppliers.name));
}
