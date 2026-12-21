import { and, desc, eq, isNull, lte, sql } from "drizzle-orm";
import { db, type DbOrTx } from "@/lib/db";
import { followUps, inventory, notifications, patients, staff } from "@/lib/db/schema";
import { permissionsForRole, type Permission } from "@/lib/permissions";
import { addDays } from "@/lib/dates";
import { EXPIRY_WARNING_DAYS } from "@/lib/inventory";
import { formatQuantity } from "@/lib/money";
import { loadSettings } from "./settings";

type NotificationInput = {
  permission: Permission;
  type: (typeof notifications.$inferInsert)["type"];
  title: string;
  body?: string | null;
  link?: string | null;
  dedupeKey: string;
};

/** Sends a notification to every active staff account holding the permission (idempotent per dedupe key). */
export async function notifyStaff(conn: DbOrTx, input: NotificationInput): Promise<void> {
  const settings = await loadSettings();
  const members = await conn
    .select({ id: staff.id, role: staff.role })
    .from(staff)
    .where(and(eq(staff.loginEnabled, true), isNull(staff.deletedAt)));
  const recipients = members.filter((m) => permissionsForRole(m.role, settings.rolePermissions).has(input.permission));
  if (recipients.length === 0) return;
  await conn
    .insert(notifications)
    .values(
      recipients.map((r) => ({
        staffId: r.id,
        type: input.type,
        title: input.title,
        body: input.body ?? null,
        link: input.link ?? null,
        dedupeKey: input.dedupeKey,
      })),
    )
    .onConflictDoNothing();
}

const generatedFor = new Set<string>();

/** Creates the day's follow-up, low-stock and expiry alerts once per day (safe to call repeatedly). */
export async function generateDailyAlerts(today: string): Promise<void> {
  if (generatedFor.has(today)) return;

  const due = await db
    .select({ count: sql<number>`count(*)::int`, overdue: sql<number>`count(*) filter (where ${followUps.dueDate} < ${today})::int` })
    .from(followUps)
    .innerJoin(patients, and(eq(patients.id, followUps.patientId), isNull(patients.deletedAt)))
    .where(and(eq(followUps.status, "pending"), lte(followUps.dueDate, today)));
  if (due[0].count > 0) {
    await notifyStaff(db, {
      permission: "followups.manage",
      type: "follow_up",
      title: `${due[0].count} follow-up${due[0].count === 1 ? "" : "s"} need attention`,
      body: due[0].overdue > 0 ? `${due[0].overdue} overdue, ${due[0].count - due[0].overdue} due today.` : "Due today.",
      link: "/follow-ups?view=attention",
      dedupeKey: `followups:${today}`,
    });
  }

  const low = await db
    .select({ id: inventory.id, name: inventory.name, stock: inventory.currentStock, unit: inventory.unit })
    .from(inventory)
    .where(and(eq(inventory.isActive, true), lte(inventory.currentStock, inventory.minStock), sql`${inventory.minStock} > 0`));
  for (const item of low) {
    await notifyStaff(db, {
      permission: "inventory.manage",
      type: "low_stock",
      title: `Low stock: ${item.name}`,
      body: `${formatQuantity(item.stock)} ${item.unit} left.`,
      link: `/inventory/${item.id}`,
      dedupeKey: `low_stock:${item.id}:${today}`,
    });
  }

  const expiring = await db
    .select({ id: inventory.id, name: inventory.name, expiry: inventory.expiryDate })
    .from(inventory)
    .where(and(eq(inventory.isActive, true), lte(inventory.expiryDate, addDays(today, EXPIRY_WARNING_DAYS)), sql`${inventory.currentStock} > 0`));
  for (const item of expiring) {
    await notifyStaff(db, {
      permission: "inventory.manage",
      type: "expiry",
      title: item.expiry && item.expiry < today ? `Expired: ${item.name}` : `Expiring soon: ${item.name}`,
      body: `Expiry date ${item.expiry}.`,
      link: `/inventory/${item.id}`,
      dedupeKey: `expiry:${item.id}:${item.expiry}`,
    });
  }

  generatedFor.add(today);
}

export async function listNotifications(staffId: string, limit = 15) {
  const items = await db
    .select()
    .from(notifications)
    .where(eq(notifications.staffId, staffId))
    .orderBy(desc(notifications.createdAt))
    .limit(limit);
  const [{ unread }] = await db
    .select({ unread: sql<number>`count(*)::int` })
    .from(notifications)
    .where(and(eq(notifications.staffId, staffId), isNull(notifications.readAt)));
  return { items, unread };
}
