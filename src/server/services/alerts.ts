import { and, asc, eq, lte, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { inventory } from "@/lib/db/schema";
import { addDays, formatDate, startOfWeek, zonedToUtc, type DateString } from "@/lib/dates";
import { EXPIRY_WARNING_DAYS } from "@/lib/inventory";
import { formatMoney } from "@/lib/money";
import type { StaffAlert } from "@/lib/notifications";
import { pluralize } from "@/lib/utils";
import { followUpSummary } from "./followups";
import { inventorySummary } from "./inventory";
import { notifyStaff, retireNotifications, type Notification } from "./notifications";
import type { ClinicSettings } from "./settings";
import { bookingsToConfirm, overdueInvoices } from "./tasks";

/** The alerts that come with a new day or week, as opposed to the ones sent the moment something happens. */
const COLLECT: Record<StaffAlert, (settings: ClinicSettings, today: DateString) => Promise<Notification[]>> = {
  async follow_up(settings, today) {
    const { overdue, dueToday } = await followUpSummary(today, settings.timezone);
    if (overdue + dueToday === 0) return [];
    return [
      {
        title: `${pluralize(overdue + dueToday, "follow-up")} to make`,
        body: [dueToday && `${dueToday} due today`, overdue && `${overdue} overdue`].filter(Boolean).join(", "),
        link: "/follow-ups?view=attention",
        dedupeKey: `follow_up:${today}`,
      },
    ];
  },

  async appointment(settings, today) {
    const { count, dayName, href } = await bookingsToConfirm(settings, today);
    if (count === 0) return [];
    return [{ title: `${pluralize(count, "booking")} to confirm for ${dayName}`, body: "Call or message the patients.", link: href, dedupeKey: `appointment:${today}` }];
  },

  async payment(settings, today) {
    const { count, balance, href } = await overdueInvoices(today);
    if (count === 0) return [];
    return [
      {
        title: `${pluralize(count, "invoice")} past ${count === 1 ? "its" : "their"} due date`,
        body: `${formatMoney(balance, settings.currency)} still to be paid.`,
        link: href,
        dedupeKey: `payment:${startOfWeek(today)}`,
      },
    ];
  },

  async low_stock(_settings, today) {
    const { reorder, outOfStock } = await inventorySummary(today);
    if (reorder === 0) return [];
    return [
      {
        title: `${pluralize(reorder, "item")} to reorder`,
        body: outOfStock ? `${outOfStock} out of stock.` : "At or below their minimum.",
        link: "/inventory?view=reorder",
        dedupeKey: `low_stock:${startOfWeek(today)}`,
      },
    ];
  },

  async expiry(_settings, today) {
    const items = await db
      .select({ id: inventory.id, name: inventory.name, expiry: inventory.expiryDate })
      .from(inventory)
      .where(and(eq(inventory.isActive, true), lte(inventory.expiryDate, addDays(today, EXPIRY_WARNING_DAYS)), sql`${inventory.currentStock} > 0`))
      .orderBy(asc(inventory.expiryDate));
    return items.map(({ id, name, expiry }) => {
      const expired = expiry! < today;
      return {
        title: `${expired ? "Expired" : "Expiring soon"}: ${name}`,
        body: `Expiry date ${formatDate(expiry)}.`,
        link: `/inventory/${id}`,
        dedupeKey: `expiry:${id}:${expiry}:${expired ? "expired" : "soon"}`,
      };
    });
  },
};

/** The first day whose unread alerts are still current. Counts are out of date once the next day or week brings new ones, so they stop adding up under the bell. */
const CURRENT_FROM: Partial<Record<StaffAlert, (today: DateString) => DateString>> = {
  follow_up: (today) => today,
  appointment: (today) => today,
  payment: startOfWeek,
  low_stock: startOfWeek,
};

let collectedFor = "";

/** Writes the alerts due today. The first page opened each day (and the reminder scheduler) runs it; repeating it adds nothing. */
export async function collectAlerts(settings: ClinicSettings, today: DateString): Promise<void> {
  // Collected again when the clinic changes which alerts it wants.
  const run = `${today}:${settings.staffAlerts.join()}`;
  if (collectedFor === run) return;
  for (const [type, currentFrom] of Object.entries(CURRENT_FROM)) {
    await retireNotifications(type as StaffAlert, zonedToUtc(currentFrom(today), "00:00", settings.timezone));
  }
  for (const type of settings.staffAlerts) {
    for (const notification of await COLLECT[type](settings, today)) await notifyStaff(db, type, notification);
  }
  collectedFor = run;
}
