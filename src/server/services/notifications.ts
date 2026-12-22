import { and, count, desc, eq, isNull, lt, type SQL } from "drizzle-orm";
import { db, type DbOrTx } from "@/lib/db";
import { notifications, staff } from "@/lib/db/schema";
import { STAFF_ALERTS, type StaffAlert } from "@/lib/notifications";
import { permissionsForRole } from "@/lib/permissions";
import { loadSettings } from "./settings";

export type Notification = { title: string; body: string; link: string; /** The same key never reaches anyone twice. */ dedupeKey: string };

/** Notifies everyone who can sign in and has the permission for this kind of alert, unless the clinic switched the kind off. */
export async function notifyStaff(conn: DbOrTx, type: StaffAlert, notification: Notification): Promise<void> {
  const settings = await loadSettings(conn);
  if (!settings.staffAlerts.includes(type)) return;
  const members = await conn
    .select({ id: staff.id, role: staff.role })
    .from(staff)
    .where(and(eq(staff.loginEnabled, true), isNull(staff.deletedAt)));
  const recipients = members.filter((m) => permissionsForRole(m.role, settings.rolePermissions).has(STAFF_ALERTS[type].permission));
  if (recipients.length === 0) return;
  await conn
    .insert(notifications)
    .values(recipients.map((r) => ({ staffId: r.id, type, ...notification })))
    .onConflictDoNothing();
}

const unread = isNull(notifications.readAt);

/** Marks alerts of a kind from before `since` as read, for everyone: newer numbers have replaced them. */
export async function retireNotifications(type: StaffAlert, since: Date): Promise<void> {
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.type, type), lt(notifications.createdAt, since), unread));
}

async function countNotifications(where: SQL | undefined): Promise<number> {
  const [row] = await db.select({ count: count() }).from(notifications).where(where);
  return row.count;
}

/** One person's notifications, newest first, with how many there are in the list and how many are unread. */
export async function listNotifications(staffId: string, options: { unreadOnly?: boolean; limit: number; offset?: number }) {
  const own = eq(notifications.staffId, staffId);
  const where = options.unreadOnly ? and(own, unread) : own;
  const [items, total, unreadCount] = await Promise.all([
    db
      .select()
      .from(notifications)
      .where(where)
      .orderBy(desc(notifications.createdAt), desc(notifications.id))
      .limit(options.limit)
      .offset(options.offset ?? 0),
    countNotifications(where),
    countNotifications(and(own, unread)),
  ]);
  return { items, total, unread: unreadCount };
}
