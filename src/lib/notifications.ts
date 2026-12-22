import { formatRelative } from "./dates";
import { EXPIRY_WARNING_DAYS } from "./inventory";
import type { Permission } from "./permissions";

/** What staff are notified about, and who: everyone who can sign in and has the permission. The clinic switches each kind on or off in Settings → Staff alerts. */
export const STAFF_ALERTS = {
  follow_up: { label: "Follow-ups due", description: "Every day, how many follow-ups are due or overdue.", permission: "followups.manage" },
  appointment: { label: "Bookings to confirm", description: "Every day, how many bookings for the next working day are not confirmed yet.", permission: "appointments.manage" },
  payment: { label: "Overdue invoices", description: "Every week, how many invoices are past their due date and how much is still to be paid on them.", permission: "billing.view" },
  low_stock: { label: "Low stock", description: "When an item falls to its minimum, and every week how many items need reordering.", permission: "inventory.manage" },
  expiry: { label: "Expiring stock", description: `When an item in stock has ${EXPIRY_WARNING_DAYS} days left, and again once it has expired.`, permission: "inventory.manage" },
} as const satisfies Record<string, { label: string; description: string; permission: Permission }>;

export type StaffAlert = keyof typeof STAFF_ALERTS;
export const STAFF_ALERT_KEYS = Object.keys(STAFF_ALERTS) as StaffAlert[];

/** A notification as the bell and the notifications page show it. */
export type NotificationItem = { id: string; type: StaffAlert; title: string; body: string; link: string; when: string; read: boolean };

type StoredNotification = Omit<NotificationItem, "when" | "read"> & { createdAt: Date; readAt: Date | null };

export function notificationItem({ id, type, title, body, link, createdAt, readAt }: StoredNotification, timeZone: string): NotificationItem {
  return { id, type, title, body, link, when: formatRelative(createdAt, timeZone), read: readAt !== null };
}
