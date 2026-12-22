import { and, gt, gte, inArray, lt, ne, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { appointments, invoices, treatmentRecords } from "@/lib/db/schema";
import { OPEN_STATUSES } from "@/lib/appointments";
import { addDays, formatDate, rangeToUtc, weekday, type DateString } from "@/lib/dates";
import type { Permission } from "@/lib/permissions";
import { awaitingInvoice } from "./clinical";
import { listDaysToClose } from "./closing";
import { followUpSummary } from "./followups";
import { inventorySummary } from "./inventory";
import type { ClinicSettings } from "./settings";

/** Work waiting for someone: each task counts records and opens the list that shows exactly those. */
export type PendingTask = { key: string; count: number; label: string; detail: string; href: string; urgent: boolean };

const countSql = sql<number>`count(*)::int`;

/** The first working day after `date`, at most a week ahead. */
function nextWorkingDay(date: DateString, workingDays: number[]): DateString {
  for (let i = 1; i <= 7; i++) if (workingDays.includes(weekday(addDays(date, i)))) return addDays(date, i);
  return addDays(date, 1);
}

async function countAppointments(from: DateString, to: DateString, statuses: typeof OPEN_STATUSES, timeZone: string): Promise<number> {
  const { start, end } = rangeToUtc(from, to, timeZone);
  const [row] = await db
    .select({ count: countSql })
    .from(appointments)
    .where(and(gte(appointments.startsAt, start), lt(appointments.startsAt, end), inArray(appointments.status, statuses)));
  return row.count;
}

/** The bookings of the next working day that nobody has confirmed yet. */
export async function bookingsToConfirm(settings: ClinicSettings, today: DateString): Promise<{ count: number; dayName: string; href: string }> {
  const day = nextWorkingDay(today, settings.workingDays);
  return {
    count: await countAppointments(day, day, ["scheduled"], settings.timezone),
    dayName: day === addDays(today, 1) ? "tomorrow" : formatDate(day, "weekdayLong"),
    href: `/appointments?from=${day}&to=${day}&status=scheduled`,
  };
}

/** Invoices past their due date with something still to pay. */
export async function overdueInvoices(today: DateString): Promise<{ count: number; balance: string; href: string }> {
  const [row] = await db
    .select({ count: countSql, balance: sql<string>`coalesce(sum(${invoices.balance}), 0)::text` })
    .from(invoices)
    .where(and(ne(invoices.status, "void"), gt(invoices.balance, "0"), lt(invoices.dueDate, today)));
  return { ...row, href: "/billing?status=overdue" };
}

/** The tasks a person can act on, most urgent first; the ones with nothing to do are left out. */
export async function listPendingTasks(permissions: Permission[], settings: ClinicSettings, today: DateString): Promise<PendingTask[]> {
  const has = (p: Permission) => permissions.includes(p);
  const tz = settings.timezone;
  const [followUps, unfinished, unconfirmed, daysToClose, overdue, [toInvoice], stock] = await Promise.all([
    has("followups.manage") ? followUpSummary(today, tz) : null,
    has("appointments.manage") ? countAppointments(addDays(today, -30), addDays(today, -1), OPEN_STATUSES, tz) : 0,
    has("appointments.manage") ? bookingsToConfirm(settings, today) : null,
    has("closing.manage") ? listDaysToClose(today, tz) : [],
    has("billing.view") ? overdueInvoices(today) : null,
    has("billing.create") && has("medical.view") ? db.select({ count: countSql }).from(treatmentRecords).where(awaitingInvoice) : [{ count: 0 }],
    has("inventory.view") ? inventorySummary(today) : null,
  ]);
  const followUpsDue = followUps ? followUps.overdue + followUps.dueToday : 0;

  const tasks: PendingTask[] = [
    {
      key: "followups",
      count: followUpsDue,
      label: "Follow-ups to make",
      detail: followUps?.overdue ? `${followUps.overdue} overdue` : "Due today",
      href: "/follow-ups",
      urgent: !!followUps?.overdue,
    },
    { key: "unfinished", count: unfinished, label: "Past appointments without an outcome", detail: "Mark them completed, cancelled or missed", href: "/appointments?range=past&status=open", urgent: true },
    {
      key: "closing",
      count: daysToClose.length,
      label: "Days to close",
      detail: daysToClose.length ? `Cash not counted since ${formatDate(daysToClose[daysToClose.length - 1])}` : "",
      href: `/reports?tab=closing&date=${daysToClose[daysToClose.length - 1]}`,
      urgent: true,
    },
    {
      key: "expiry",
      count: stock ? stock.expired + stock.expiring : 0,
      label: "Stock expired or expiring soon",
      detail: stock?.expired ? `${stock.expired} already expired` : "Use it first",
      href: "/inventory?view=expiry",
      urgent: !!stock?.expired,
    },
    {
      key: "unconfirmed",
      count: unconfirmed?.count ?? 0,
      label: `Bookings to confirm for ${unconfirmed?.dayName}`,
      detail: "Call or message the patients",
      href: unconfirmed?.href ?? "",
      urgent: false,
    },
    { key: "toInvoice", count: toInvoice.count, label: "Treatments not invoiced", detail: "Recorded with a charge, on no invoice", href: "/treatments?invoice=none", urgent: false },
    { key: "overdue", count: overdue?.count ?? 0, label: "Invoices past their due date", detail: "Remind the patients", href: overdue?.href ?? "", urgent: false },
    {
      key: "reorder",
      count: stock?.reorder ?? 0,
      label: "Items to reorder",
      detail: stock?.outOfStock ? `${stock.outOfStock} out of stock` : "At or below their minimum",
      href: "/inventory?view=reorder",
      urgent: !!stock?.outOfStock,
    },
  ];
  return tasks.filter((t) => t.count > 0).sort((a, b) => Number(b.urgent) - Number(a.urgent));
}
