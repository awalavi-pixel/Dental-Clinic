import { and, desc, eq, gt, gte, isNull, lt, lte, ne, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { expenses, invoices, patients, payments, treatmentCategory, treatmentRecords, treatments } from "@/lib/db/schema";
import { endOfMonth, lastMonths, rangeToUtc, type DateString } from "@/lib/dates";
import { money } from "@/lib/money";

/**
 * Clinic analytics, shared by the dashboard and the reports so their figures always agree.
 * - Billed: invoice totals (void invoices excluded), by issue date.
 * - Collected: completed payments, by the day they were received in the clinic's time zone.
 * - Outstanding: what is still owed on invoices right now.
 * Collected money is cash received, never profit: expenses are reported beside it, not netted into "profit".
 */

export type TreatmentCategory = (typeof treatmentCategory.enumValues)[number];

/** Money billed, collected and spent over [from, to] (calendar dates in the clinic's zone); outstanding is as of now. */
export async function financialSummary(from: DateString, to: DateString, timeZone: string) {
  const { start, end } = rangeToUtc(from, to, timeZone);
  const [[billing], [collections], [spending], [receivables]] = await Promise.all([
    db
      .select({
        billed: sql<string>`coalesce(sum(${invoices.total}), 0)`,
        discounts: sql<string>`coalesce(sum(${invoices.itemDiscountTotal} + ${invoices.invoiceDiscountAmount}), 0)`,
        count: sql<number>`count(*)::int`,
      })
      .from(invoices)
      .where(and(ne(invoices.status, "void"), gte(invoices.issueDate, from), lte(invoices.issueDate, to))),
    db
      .select({ collected: sql<string>`coalesce(sum(${payments.amount}), 0)`, count: sql<number>`count(*)::int` })
      .from(payments)
      .where(and(eq(payments.status, "completed"), gte(payments.paidAt, start), lt(payments.paidAt, end))),
    db
      .select({ spent: sql<string>`coalesce(sum(${expenses.amount}), 0)`, count: sql<number>`count(*)::int` })
      .from(expenses)
      .where(and(isNull(expenses.deletedAt), gte(expenses.expenseDate, from), lte(expenses.expenseDate, to))),
    db
      .select({ amount: sql<string>`coalesce(sum(${invoices.balance}), 0)`, count: sql<number>`count(*)::int` })
      .from(invoices)
      .where(and(ne(invoices.status, "void"), gt(invoices.balance, "0"))),
  ]);
  return {
    billed: billing.billed,
    discounts: billing.discounts,
    invoiceCount: billing.count,
    collected: collections.collected,
    paymentCount: collections.count,
    expenses: spending.spent,
    expenseCount: spending.count,
    /** Collected minus expenses: the cash the clinic kept over the period. */
    netOperating: money(collections.collected).minus(money(spending.spent)).toFixed(2),
    outstanding: receivables.amount,
    openInvoiceCount: receivables.count,
  };
}

export type MonthlyFinance = { month: string; billed: string; collected: string };

/** Billed and collected per calendar month for the `months` months ending with the month of `today` (which is month-to-date). */
export async function monthlyFinance(today: DateString, months: number, timeZone: string): Promise<MonthlyFinance[]> {
  const keys = lastMonths(today, months);
  const first = `${keys[0]}-01`;
  const last = endOfMonth(today);
  const { start, end } = rangeToUtc(first, last, timeZone);
  const [billed, collected] = await Promise.all([
    db
      .select({ month: sql<string>`to_char(${invoices.issueDate}, 'YYYY-MM')`.as("month"), amount: sql<string>`sum(${invoices.total})` })
      .from(invoices)
      .where(and(ne(invoices.status, "void"), gte(invoices.issueDate, first), lte(invoices.issueDate, last)))
      .groupBy(sql`"month"`),
    db
      .select({ month: sql<string>`to_char(${payments.paidAt} at time zone ${timeZone}, 'YYYY-MM')`.as("month"), amount: sql<string>`sum(${payments.amount})` })
      .from(payments)
      .where(and(eq(payments.status, "completed"), gte(payments.paidAt, start), lt(payments.paidAt, end)))
      .groupBy(sql`"month"`),
  ]);
  const billedBy = new Map(billed.map((r) => [r.month, r.amount]));
  const collectedBy = new Map(collected.map((r) => [r.month, r.amount]));
  return keys.map((month) => ({ month, billed: billedBy.get(month) ?? "0.00", collected: collectedBy.get(month) ?? "0.00" }));
}

/** Patients registered per calendar month for the `months` months ending with the month of `today` (archived and merged records excluded). */
export async function monthlyNewPatients(today: DateString, months: number): Promise<{ month: string; count: number }[]> {
  const keys = lastMonths(today, months);
  const rows = await db
    .select({ month: sql<string>`to_char(${patients.registrationDate}, 'YYYY-MM')`.as("month"), count: sql<number>`count(*)::int` })
    .from(patients)
    .where(and(isNull(patients.deletedAt), gte(patients.registrationDate, `${keys[0]}-01`), lte(patients.registrationDate, endOfMonth(today))))
    .groupBy(sql`"month"`);
  const countBy = new Map(rows.map((r) => [r.month, r.count]));
  return keys.map((month) => ({ month, count: countBy.get(month) ?? 0 }));
}

/** Treatments performed over [from, to] per catalogue category, most first. Treatments outside the catalogue count as "other". */
export async function treatmentsByCategory(from: DateString, to: DateString): Promise<{ category: TreatmentCategory; count: number }[]> {
  return db
    .select({ category: sql<TreatmentCategory>`coalesce(${treatments.category}, 'other')`.as("category"), count: sql<number>`count(*)::int` })
    .from(treatmentRecords)
    .leftJoin(treatments, eq(treatments.id, treatmentRecords.treatmentId))
    .where(and(gte(treatmentRecords.performedOn, from), lte(treatmentRecords.performedOn, to)))
    .groupBy(sql`"category"`)
    .orderBy(desc(sql`count(*)`), sql`"category"`);
}
