import { and, desc, eq, gte, isNull, lt, lte, ne, sql, type SQL } from "drizzle-orm";
import { db, type DbOrTx } from "@/lib/db";
import { expenses, invoiceItems, invoices, patients, payments, staff, treatmentCategory, treatments } from "@/lib/db/schema";
import type { PaymentMethod } from "@/lib/billing";
import { addDays, rangeToUtc, type DateRange, type DateString } from "@/lib/dates";
import type { ExpenseCategory } from "@/lib/expenses";
import { money } from "@/lib/money";
import { splitRange, type Granularity, type Period } from "@/lib/reports";
import { agedBalances, openInvoices } from "./billing-reads";

/**
 * Financial figures, shared by the dashboard, the reports and the daily closing so they always agree.
 * - Billed: invoice totals after discounts (void invoices excluded), by issue date.
 * - Unpaid: what is still owed today on the invoices of the period.
 * - Collected: completed payments, by the day they were received in the clinic's time zone.
 * - Outstanding: what is still owed on invoices right now, whenever they were issued.
 * Collected money is cash received, never profit. Net operating balance is collected minus expenses.
 */

export type TreatmentCategory = (typeof treatmentCategory.enumValues)[number];

const issuedIn = ({ from, to }: DateRange) => and(ne(invoices.status, "void"), gte(invoices.issueDate, from), lte(invoices.issueDate, to));
const spentIn = ({ from, to }: DateRange) => and(isNull(expenses.deletedAt), gte(expenses.expenseDate, from), lte(expenses.expenseDate, to));
function receivedIn({ from, to }: DateRange, timeZone: string) {
  const { start, end } = rangeToUtc(from, to, timeZone);
  return and(eq(payments.status, "completed"), gte(payments.paidAt, start), lt(payments.paidAt, end));
}

const billedSql = sql<string>`coalesce(sum(${invoices.total}), 0)`;
const unpaidSql = sql<string>`coalesce(sum(${invoices.balance}), 0)`;
const discountsSql = sql<string>`coalesce(sum(${invoices.itemDiscountTotal} + ${invoices.invoiceDiscountAmount}), 0)`;
const collectedSql = sql<string>`coalesce(sum(${payments.amount}), 0)`;
const spentSql = sql<string>`coalesce(sum(${expenses.amount}), 0)`;
const countSql = sql<number>`count(*)::int`;

export async function financialSummary(range: DateRange, timeZone: string) {
  const [[billing], [collections], [spending]] = await Promise.all([
    db
      .select({ billed: billedSql, unpaid: unpaidSql, discounts: discountsSql, invoices: countSql, patients: sql<number>`count(distinct ${invoices.patientId})::int` })
      .from(invoices)
      .where(issuedIn(range)),
    db.select({ collected: collectedSql, payments: countSql }).from(payments).where(receivedIn(range, timeZone)),
    db.select({ expenses: spentSql, expenseCount: countSql }).from(expenses).where(spentIn(range)),
  ]);
  return { ...billing, ...collections, ...spending, net: money(collections.collected).minus(spending.expenses).toFixed(2) };
}

export type FinancialSummary = Awaited<ReturnType<typeof financialSummary>>;

/** Everything still owed, by the age of the invoice. */
export async function receivables(today: DateString) {
  const { amounts, counts } = agedBalances(today);
  const [row] = await db
    .select({ amount: unpaidSql, invoices: countSql, patients: sql<number>`count(distinct ${invoices.patientId})::int`, amounts, counts })
    .from(invoices)
    .where(openInvoices);
  return row;
}

/** What patients owed at the end of a day, by today's records: the invoices issued until then minus the payments received until then. */
export async function outstandingOn(day: DateString, timeZone: string): Promise<string> {
  const { end } = rangeToUtc(day, day, timeZone);
  const [[billed], [paid]] = await Promise.all([
    db.select({ amount: billedSql }).from(invoices).where(and(ne(invoices.status, "void"), lte(invoices.issueDate, day))),
    db.select({ amount: collectedSql }).from(payments).where(and(eq(payments.status, "completed"), lt(payments.paidAt, end))),
  ]);
  return money(billed.amount).minus(paid.amount).toFixed(2);
}

/** The calendar start of the period a day falls in, matching `Period.key`. */
export const periodKey = (granularity: Granularity, day: SQL) => sql<string>`to_char(date_trunc(${granularity}, (${day})::timestamp), 'YYYY-MM-DD')`.as("period");

export type FinancePeriod = Period & { billed: string; discounts: string; collected: string; expenses: string; net: string };

export async function financeByPeriod(range: DateRange, granularity: Granularity, timeZone: string): Promise<FinancePeriod[]> {
  const [billing, collections, spending] = await Promise.all([
    db
      .select({ period: periodKey(granularity, sql`${invoices.issueDate}`), billed: billedSql, discounts: discountsSql })
      .from(invoices)
      .where(issuedIn(range))
      .groupBy(sql`"period"`),
    db
      .select({ period: periodKey(granularity, sql`${payments.paidAt} at time zone ${timeZone}`), collected: collectedSql })
      .from(payments)
      .where(receivedIn(range, timeZone))
      .groupBy(sql`"period"`),
    db
      .select({ period: periodKey(granularity, sql`${expenses.expenseDate}`), expenses: spentSql })
      .from(expenses)
      .where(spentIn(range))
      .groupBy(sql`"period"`),
  ]);
  const billingBy = new Map(billing.map((r) => [r.period, r]));
  const collectedBy = new Map(collections.map((r) => [r.period, r.collected]));
  const spentBy = new Map(spending.map((r) => [r.period, r.expenses]));
  return splitRange(range, granularity).map((p) => {
    const collected = collectedBy.get(p.key) ?? "0.00";
    const spent = spentBy.get(p.key) ?? "0.00";
    return {
      ...p,
      billed: billingBy.get(p.key)?.billed ?? "0.00",
      discounts: billingBy.get(p.key)?.discounts ?? "0.00",
      collected,
      expenses: spent,
      net: money(collected).minus(spent).toFixed(2),
    };
  });
}

/** What patients owed at the end of each period, by today's records (see outstandingOn). */
export async function outstandingByPeriod(range: DateRange, granularity: Granularity, timeZone: string): Promise<(Period & { outstanding: string })[]> {
  const [before, periods] = await Promise.all([outstandingOn(addDays(range.from, -1), timeZone), financeByPeriod(range, granularity, timeZone)]);
  let owed = money(before);
  return periods.map(({ billed, collected, ...period }) => {
    owed = owed.plus(billed).minus(collected);
    return { ...period, outstanding: owed.toFixed(2) };
  });
}

/**
 * Billed revenue per treatment. An invoice-level discount is spread over the invoice's lines in
 * proportion to their amounts, with the rounding difference on the largest line, so the treatments
 * add up to exactly what was billed.
 */
export async function revenueByTreatment(range: DateRange) {
  const lines = sql`(${invoices.subtotal} - ${invoices.itemDiscountTotal})`;
  const share = sql`case when ${lines} = 0 then 0 else round(${invoiceItems.lineTotal} * ${invoices.total} / ${lines}, 2) end`;
  const largest = sql`row_number() over (partition by ${invoices.id} order by ${invoiceItems.lineTotal} desc, ${invoiceItems.id}) = 1`;
  const billedLines = db
    .select({
      treatmentId: invoiceItems.treatmentId,
      description: invoiceItems.description,
      quantity: invoiceItems.quantity,
      amount: sql<string>`${share} + case when ${largest} then ${invoices.total} - sum(${share}) over (partition by ${invoices.id}) else 0 end`.as("amount"),
    })
    .from(invoiceItems)
    .innerJoin(invoices, eq(invoices.id, invoiceItems.invoiceId))
    .where(issuedIn(range))
    .as("billed_lines");
  const name = sql<string>`coalesce(${treatments.name}, ${billedLines.description})`;
  const category = sql<TreatmentCategory>`coalesce(${treatments.category}, 'other')`;
  return db
    .select({ name: name.as("name"), category: category.as("category"), quantity: sql<number>`sum(${billedLines.quantity})::int`, amount: sql<string>`sum(${billedLines.amount})` })
    .from(billedLines)
    .leftJoin(treatments, eq(treatments.id, billedLines.treatmentId))
    .groupBy(name, category)
    .orderBy(desc(sql`sum(${billedLines.amount})`), name);
}

/** Billed and collected per dentist on the invoice; invoices without a dentist come under null. */
export async function revenueByDentist(range: DateRange, timeZone: string) {
  const [billing, collections] = await Promise.all([
    db
      .select({ dentistId: invoices.dentistId, name: staff.fullName, invoices: countSql, billed: billedSql, patients: sql<number>`count(distinct ${invoices.patientId})::int` })
      .from(invoices)
      .leftJoin(staff, eq(staff.id, invoices.dentistId))
      .where(issuedIn(range))
      .groupBy(invoices.dentistId, staff.fullName),
    db
      .select({ dentistId: invoices.dentistId, name: staff.fullName, collected: collectedSql })
      .from(payments)
      .innerJoin(invoices, eq(invoices.id, payments.invoiceId))
      .leftJoin(staff, eq(staff.id, invoices.dentistId))
      .where(receivedIn(range, timeZone))
      .groupBy(invoices.dentistId, staff.fullName),
  ]);
  const rows = new Map<string | null, { dentistId: string | null; name: string | null; invoices: number; patients: number; billed: string; collected: string }>();
  for (const b of billing) rows.set(b.dentistId, { ...b, collected: "0.00" });
  for (const c of collections) rows.set(c.dentistId, { ...(rows.get(c.dentistId) ?? { invoices: 0, patients: 0, billed: "0.00" }), ...c });
  return [...rows.values()].sort((a, b) => money(b.billed).comparedTo(a.billed) || money(b.collected).comparedTo(a.collected));
}

/** Lifetime value: the patients who have paid the most since they first came, with all they were billed. */
export async function topPatients(limit: number) {
  const paid = sql<string>`coalesce(sum(${invoices.amountPaid}), 0)`;
  return db
    .select({ patientId: patients.id, name: patients.fullName, patientCode: patients.patientCode, billed: billedSql, paid })
    .from(invoices)
    .innerJoin(patients, eq(patients.id, invoices.patientId))
    .where(and(ne(invoices.status, "void"), isNull(patients.deletedAt)))
    .groupBy(patients.id)
    .having(sql`sum(${invoices.amountPaid}) > 0`)
    .orderBy(desc(paid), desc(billedSql), patients.patientCode)
    .limit(limit);
}

export async function collectionsByMethod(range: DateRange, timeZone: string): Promise<{ method: PaymentMethod; amount: string; payments: number }[]> {
  return db
    .select({ method: payments.method, amount: collectedSql, payments: countSql })
    .from(payments)
    .where(receivedIn(range, timeZone))
    .groupBy(payments.method)
    .orderBy(desc(collectedSql));
}

export async function expensesByCategory(range: DateRange): Promise<{ category: ExpenseCategory; amount: string; expenses: number }[]> {
  return db
    .select({ category: expenses.category, amount: spentSql, expenses: countSql })
    .from(expenses)
    .where(spentIn(range))
    .groupBy(expenses.category)
    .orderBy(desc(spentSql));
}

export type CashMovement = { day: DateString; received: string; paidOut: string };

/** Cash in and out of the drawer per day: cash payments received and expenses paid in cash. Days without any are left out. */
export async function cashMovements(range: DateRange, timeZone: string, conn: DbOrTx = db): Promise<Map<DateString, CashMovement>> {
  const receivedDay = sql<string>`to_char(${payments.paidAt} at time zone ${timeZone}, 'YYYY-MM-DD')`.as("day");
  // One after the other: a transaction's connection runs a single query at a time.
  const received = await conn
    .select({ day: receivedDay, amount: collectedSql })
    .from(payments)
    .where(and(receivedIn(range, timeZone), eq(payments.method, "cash")))
    .groupBy(sql`"day"`);
  const paidOut = await conn
    .select({ day: expenses.expenseDate, amount: spentSql })
    .from(expenses)
    .where(and(spentIn(range), eq(expenses.paymentMethod, "cash")))
    .groupBy(expenses.expenseDate);
  const days = new Map<DateString, CashMovement>();
  for (const r of received) days.set(r.day, { day: r.day, received: r.amount, paidOut: "0.00" });
  for (const p of paidOut) days.set(p.day, { day: p.day, received: days.get(p.day)?.received ?? "0.00", paidOut: p.amount });
  return days;
}
