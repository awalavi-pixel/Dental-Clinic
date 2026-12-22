import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { addDays } from "@/lib/dates";
import { closeDay, closingSchema, getClosingDay, lastOpeningCash, listDaysToClose, reopenDay } from "@/server/services/closing";
import { createExpense, expenseReport, expenseSchema, listExpenses, removeExpense, updateExpense } from "@/server/services/expenses";
import { createItem, getItem, inventorySummary, itemSchema, listItems, listMovements, movementSchema, newItemSchema, recordMovement, saveSupplier, setItemActive, supplierSchema, updateItem } from "@/server/services/inventory";
import { listNotifications } from "@/server/services/notifications";
import { voidPayment } from "@/server/services/billing";
import { bill, openClinic, pay, refusal, register, value, type Clinic } from "../support/clinic";

let clinic: Clinic;
beforeAll(async () => {
  clinic = await openClinic();
});

const addItem = async (details: Record<string, unknown> = {}) =>
  (await createItem(clinic.owner, newItemSchema.parse({ name: "Nitrile gloves", category: "Disposables", unit: "box", minStock: "5", openingStock: "10", ...details }))).id;
const moveStock = (itemId: string, type: string, quantity: string, details: Record<string, unknown> = {}) =>
  recordMovement(clinic.owner, itemId, movementSchema.parse({ type, quantity, ...details }), clinic.today, crypto.randomUUID());

describe("inventory", () => {
  it("changes stock only through movements that add up to it", async () => {
    const id = await addItem();
    const { id: supplierId } = await saveSupplier(clinic.owner, null, supplierSchema.parse({ name: "Dental Supplies Co", phone: "021-34567890" }));
    await moveStock(id, "purchase", "12.5", { unitCost: "1,250.75", supplierId, expiryDate: addDays(clinic.today, 400) });
    await moveStock(id, "usage", "4");
    await moveStock(id, "damaged", "1.5");
    await moveStock(id, "adjustment_in", "2", { notes: "Found on the shelf" });
    expect(await getItem(id)).toMatchObject({ currentStock: "19.00", purchasePrice: "1250.75", supplierName: "Dental Supplies Co", lastPurchaseDate: clinic.today, expiryDate: addDays(clinic.today, 400) });
    const { rows } = await listMovements({ itemId: id, page: 1 }, clinic.settings.timezone);
    expect(rows.map((m) => [m.type, m.quantity, m.balanceAfter])).toEqual([
      ["adjustment_in", "2.00", "19.00"],
      ["damaged", "-1.50", "17.00"],
      ["usage", "-4.00", "18.50"],
      ["purchase", "12.50", "22.50"],
      ["adjustment_in", "10.00", "10.00"],
    ]);
    // Editing the item leaves its stock alone.
    await updateItem(clinic.owner, id, itemSchema.parse({ name: "Gloves, nitrile", category: "Disposables", unit: "box", minStock: "8" }));
    expect(await getItem(id)).toMatchObject({ name: "Gloves, nitrile", minStock: "8.00", currentStock: "19.00" });
  });

  it("never goes below zero, also when several people take the last pieces at once", async () => {
    const id = await addItem({ name: "Anaesthetic", openingStock: "3", minStock: "0" });
    expect(await refusal(moveStock(id, "usage", "3.01"))).toMatch(/Only 3 boxes of Anaesthetic in stock/);
    const attempts = await Promise.allSettled(Array.from({ length: 5 }, () => moveStock(id, "usage", "1")));
    expect(attempts.filter((a) => a.status === "fulfilled")).toHaveLength(3);
    expect(await getItem(id)).toMatchObject({ currentStock: "0.00" });
    expect(await refusal(db.execute(sql`update inventory set current_stock = -1 where id = ${id}`))).toMatch(/below zero/);
  });

  it("wants a reason for a count correction, and an active item", async () => {
    expect(movementSchema.safeParse({ type: "adjustment_out", quantity: "1" }).error?.issues[0].message).toMatch(/Say why/);
    const id = await addItem({ name: "Old item" });
    await setItemActive(clinic.owner, id, false);
    expect(await refusal(moveStock(id, "usage", "1"))).toMatch(/inactive/);
    expect((await listItems({ page: 1 }, clinic.today)).rows.map((r) => r.id)).not.toContain(id);
    expect((await listItems({ page: 1, view: "inactive" }, clinic.today)).rows.map((r) => r.id)).toContain(id);
  });

  it("alerts once when stock falls to its minimum, even with many movements at the same moment", async () => {
    // More at once than the pool has connections: a movement that needed a second one would wait forever.
    const ids = await Promise.all(Array.from({ length: 14 }, (_, i) => addItem({ name: `Burs ${i}`, openingStock: "6", minStock: "5" })));
    await Promise.all(ids.map((id) => moveStock(id, "usage", "1")));
    await moveStock(ids[0], "usage", "1");
    const { items } = await listNotifications(clinic.owner.id, { limit: 100 });
    expect(items.filter((n) => n.title === "Low stock: Burs 0")).toMatchObject([{ type: "low_stock", body: "5 boxes left.", link: `/inventory/${ids[0]}` }]);
    expect(items.filter((n) => n.title.startsWith("Low stock: Burs"))).toHaveLength(14);
  });

  it("counts what to reorder, what expires and what it is worth", async () => {
    const before = await inventorySummary(clinic.today);
    await addItem({ name: "Low", openingStock: "2", minStock: "2", purchasePrice: "100.10" });
    await addItem({ name: "Out", openingStock: "0", minStock: "1" });
    await addItem({ name: "Expired", expiryDate: addDays(clinic.today, -1) });
    await addItem({ name: "Expiring", expiryDate: addDays(clinic.today, 30) });
    const after = await inventorySummary(clinic.today);
    expect([after.reorder - before.reorder, after.outOfStock - before.outOfStock, after.expired - before.expired, after.expiring - before.expiring]).toEqual([2, 1, 1, 1]);
    expect(Number(after.stockValue) - Number(before.stockValue)).toBeCloseTo(200.2, 2);
    const names = async (view: "reorder" | "expiry") => (await listItems({ page: 1, view }, clinic.today)).rows.map((r) => r.name);
    expect(await names("reorder")).toEqual(expect.arrayContaining(["Low", "Out"]));
    expect(await names("expiry")).toEqual(["Expired", "Expiring"]);
  });
});

describe("expenses", () => {
  const spend = (details: Record<string, unknown> = {}) => expenseSchema(clinic.today).parse({ expenseDate: clinic.today, category: "utilities", amount: "4,500", paymentMethod: "cash", description: "Electricity bill", ...details });

  it("adds up by category and month, and keeps removed ones out of the totals but on file", async () => {
    const year = Number(clinic.today.slice(0, 4)) - 1;
    const on = (day: string) => `${year}-${day}`;
    await createExpense(clinic.owner, spend({ expenseDate: on("01-31"), amount: "1000.10" }), null, "PKR", crypto.randomUUID());
    await createExpense(clinic.owner, spend({ expenseDate: on("02-01"), amount: "2000.20", category: "rent", description: "Rent" }), null, "PKR", crypto.randomUUID());
    const { id } = await createExpense(clinic.owner, spend({ expenseDate: on("02-28"), amount: "999" }), null, "PKR", crypto.randomUUID());
    await removeExpense(clinic.owner, id, "Entered twice", "PKR");
    const report = await expenseReport(year);
    expect(report).toMatchObject({ amount: "3000.30", count: 2 });
    expect(report.categories.map((c) => [c.category, c.amount])).toEqual([["rent", "2000.20"], ["utilities", "1000.10"]]);
    expect(report.months.filter((m) => m.count).map((m) => [m.month, m.amount])).toEqual([[1, "1000.10"], [2, "2000.20"]]);
    const removed = await listExpenses({ removed: true, page: 1 });
    expect(removed.rows).toMatchObject([{ id, deleteReason: "Entered twice", deletedByName: "Dr. Test Owner" }]);
    expect(await refusal(updateExpense(clinic.owner, id, spend(), null, "PKR"))).toMatch(/was removed/);
    expect(await refusal(removeExpense(clinic.owner, id, "Again", "PKR"))).toMatch(/already removed/);
  });

  it("logs a correction and refuses zero and future dates", async () => {
    const { id } = await createExpense(clinic.owner, spend(), null, "PKR", crypto.randomUUID());
    await updateExpense(clinic.owner, id, spend({ amount: "4600" }), null, "PKR");
    expect(await value(sql`select changes->'amount'->>'to' from audit_logs where entity_id = ${id} and action = 'expense.update'`)).toBe("4600.00");
    expect(expenseSchema(clinic.today).safeParse({ ...spend(), amount: "0" }).success).toBe(false);
    expect(expenseSchema(clinic.today).safeParse({ ...spend(), expenseDate: addDays(clinic.today, 1) }).success).toBe(false);
  });
});

describe("closing the day", () => {
  it("expects opening cash plus cash received minus cash paid out", async () => {
    const day = addDays(clinic.today, -3);
    const { id: patientId } = await register(clinic, { registrationDate: day });
    const invoiceId = await bill(clinic, patientId, { issueDate: day, items: [{ unitPrice: "10000" }] });
    const cash = await pay(clinic, patientId, invoiceId, "3000.50", { paidOn: day, paidTime: "23:59" });
    await pay(clinic, patientId, invoiceId, "2000", { paidOn: day, method: "card" });
    await pay(clinic, patientId, invoiceId, "1000", { paidOn: addDays(day, 1), paidTime: "00:00" });
    await createExpense(clinic.owner, expenseSchema(clinic.today).parse({ expenseDate: day, category: "other", amount: "500.25", paymentMethod: "cash", description: "Tea" }), null, "PKR", crypto.randomUUID());
    expect(await getClosingDay(day, clinic.settings.timezone)).toMatchObject({ received: "3000.50", paidOut: "500.25", closing: null });

    const count = (countedCash: string, notes = "") => closeDay(clinic.owner, day, closingSchema.parse({ openingCash: "5000", countedCash, notes }), clinic.settings);
    expect(await refusal(count("7000"))).toMatch(/PKR 500.25 short/);
    expect(await count("7000", "Change given wrongly")).toEqual({ difference: "-500.25" });
    expect(await refusal(count("7500.25"))).toMatch(/already been closed/);
    expect(await getClosingDay(day, clinic.settings.timezone)).toMatchObject({ changedSince: false, closing: { expectedCash: "7500.25", countedCash: "7000.00", difference: "-500.25", closedByName: "Dr. Test Owner" } });
    expect(await lastOpeningCash(clinic.today)).toEqual({ day, amount: "5000.00" });
    // The day after had cash too and is still open.
    expect(await listDaysToClose(clinic.today, clinic.settings.timezone)).toEqual([addDays(day, 1)]);

    // A payment voided later shows that the day needs another count.
    await voidPayment(clinic.owner, cash.id, "Bounced", clinic.settings);
    expect(await getClosingDay(day, clinic.settings.timezone)).toMatchObject({ received: "0.00", changedSince: true });
    await reopenDay(clinic.owner, day, "Recount", "PKR");
    expect((await getClosingDay(day, clinic.settings.timezone)).closing).toBeNull();
    expect(await refusal(reopenDay(clinic.owner, day, "Recount", "PKR"))).toMatch(/not closed/);
    expect(await value(sql`select changes->'closing'->'from'->>'countedCash' from audit_logs where entity_type = 'closing' and action = 'closing.reopen'`)).toBe("7000.00");
  });
});
