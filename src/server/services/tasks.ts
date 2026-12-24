import { and, gt, lt, ne, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { invoices, treatmentRecords } from "@/lib/db/schema";
import { addDays, eachDay, formatDate, toZoned, type DateString } from "@/lib/dates";
import { whyClosed } from "@/lib/days-off";
import type { Permission } from "@/lib/permissions";
import { countAppointments } from "./appointments";
import { overdueBackup } from "./backups";
import { awaitingInvoice } from "./clinical";
import { listDaysToClose } from "./closing";
import { countBookedOnDaysOff, listDaysOff } from "./days-off";
import { followUpSummary } from "./followups";
import { inventorySummary } from "./inventory";
import { labSummary } from "./lab";
import { countTreatmentLeft } from "./recall";
import { isOpenTo, type RecordReader } from "./record-access";
import type { ClinicSettings } from "./settings";

/** Work waiting for someone: each task counts records and opens the list that shows exactly those. */
export type PendingTask = { key: string; count: number; label: string; detail: string; href: string; urgent: boolean };

const countSql = sql<number>`count(*)::int`;

/** The first working day after `date`; the day after it when the clinic is closed for the next month. */
async function nextWorkingDay(date: DateString, settings: ClinicSettings): Promise<DateString> {
  const coming = eachDay(addDays(date, 1), addDays(date, 31));
  const daysOff = await listDaysOff({ from: coming[0], to: coming[coming.length - 1] });
  return coming.find((day) => !whyClosed(day, null, settings.workingDays, daysOff)) ?? coming[0];
}

/** The bookings of the next working day that nobody has confirmed yet. */
export async function bookingsToConfirm(settings: ClinicSettings, today: DateString): Promise<{ count: number; dayName: string; href: string }> {
  const day = await nextWorkingDay(today, settings);
  return {
    count: await countAppointments(day, day, "scheduled", settings.timezone),
    dayName: day === addDays(today, 1) ? "tomorrow" : formatDate(day, day < addDays(today, 7) ? "weekdayLong" : "day"),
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
export async function listPendingTasks(person: RecordReader, settings: ClinicSettings, today: DateString): Promise<PendingTask[]> {
  const has = (p: Permission) => person.permissions.includes(p);
  const tz = settings.timezone;
  const [followUps, treatmentLeft, lab, onDaysOff, notReminded, unfinished, unconfirmed, daysToClose, overdue, [toInvoice], stock, backup] = await Promise.all([
    has("followups.manage") ? followUpSummary(today, tz) : null,
    has("followups.manage") ? countTreatmentLeft(today, tz) : 0,
    has("lab.manage") ? labSummary(person, { today, timeZone: tz }) : null,
    has("appointments.manage") ? countBookedOnDaysOff(tz) : 0,
    has("appointments.manage") ? countAppointments(today, addDays(today, 30), "not_reminded", tz) : 0,
    has("appointments.manage") ? countAppointments(addDays(today, -30), addDays(today, -1), "open", tz) : 0,
    has("appointments.manage") ? bookingsToConfirm(settings, today) : null,
    has("closing.manage") ? listDaysToClose(today, tz) : [],
    has("billing.view") ? overdueInvoices(today) : null,
    has("billing.create") && has("medical.view") ? db.select({ count: countSql }).from(treatmentRecords).where(and(awaitingInvoice, isOpenTo(person, treatmentRecords.patientId))) : [{ count: 0 }],
    has("inventory.view") ? inventorySummary(today) : null,
    has("settings.manage") ? overdueBackup() : null,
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
    {
      key: "lab",
      count: lab ? lab.late + lab.toBook : 0,
      label: "Lab work to follow up",
      detail: [lab?.late && `${lab.late} late from the laboratory`, lab?.toBook && `${lab.toBook} back without a visit booked`].filter(Boolean).join(", "),
      href: "/lab",
      urgent: !!lab?.late,
    },
    { key: "daysOff", count: onDaysOff, label: "Appointments on days off", detail: "Move them to another day", href: "/calendar/days-off", urgent: true },
    { key: "notReminded", count: notReminded, label: "Reminders that did not arrive", detail: "Call the patients about their appointment", href: "/appointments?range=upcoming&status=not_reminded", urgent: true },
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
    { key: "recall", count: treatmentLeft, label: "Treatment not finished, no visit booked", detail: "Call the patients to book it", href: "/follow-ups?view=recall&why=treatment", urgent: false },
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
    {
      key: "backup",
      count: backup ? 1 : 0,
      label: "Backup to make",
      detail: backup?.last ? `The last one is from ${formatDate(toZoned(backup.last, tz).date)}` : "There is none yet",
      href: "/settings/backup",
      urgent: false,
    },
  ];
  return tasks.filter((t) => t.count > 0).sort((a, b) => Number(b.urgent) - Number(a.urgent));
}
