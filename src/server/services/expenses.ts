import { and, desc, eq, gte, ilike, isNotNull, isNull, lt, lte, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import { db } from "@/lib/db";
import { expenses, staff } from "@/lib/db/schema";
import { UserError } from "@/lib/action-result";
import { PAYMENT_METHODS, type PaymentMethod } from "@/lib/billing";
import { addMonths, formatDate, startOfMonth, startOfYear } from "@/lib/dates";
import { EXPENSE_CATEGORIES, type ExpenseCategory } from "@/lib/expenses";
import { expenseCategoryLabels } from "@/lib/labels";
import { formatMoney, money, sum, toDb } from "@/lib/money";
import { amount, optionalText, requiredDate, requiredText } from "@/lib/validation";
import { escapeLike } from "@/lib/search-query";
import { audit, diff, type Actor } from "./audit";
import { hasWords } from "./matching";
import { claimSubmission } from "./submissions";

/* ------------------------------------------------------------------ input */

/** Expenses are recorded once paid, so the date cannot be after today. */
export function expenseSchema(today: string) {
  return z.object({
    expenseDate: requiredDate("Enter the date it was paid").refine((d) => d <= today, "The date cannot be in the future"),
    category: z.enum(EXPENSE_CATEGORIES, { error: "Choose a category" }),
    amount: amount("Enter the amount paid").refine((v) => money(v).greaterThan(0), "Enter an amount above zero"),
    paymentMethod: z.enum(PAYMENT_METHODS, { error: "Choose how it was paid" }),
    description: requiredText(300, "Describe the expense"),
    paidTo: optionalText(120),
    reference: optionalText(80),
  });
}

export type ExpenseInput = z.infer<ReturnType<typeof expenseSchema>>;

/** A stored receipt file. */
export type Receipt = { key: string; name: string; type: string };

function columns(input: ExpenseInput) {
  return { ...input, amount: toDb(money(input.amount)) };
}

function describe(input: Pick<ExpenseInput, "category" | "amount" | "expenseDate" | "description">, currency: string): string {
  return `${expenseCategoryLabels[input.category]}, ${formatMoney(input.amount, currency)} on ${formatDate(input.expenseDate)}: ${input.description}`;
}

/* ----------------------------------------------------------------- writes */

export async function createExpense(actor: Actor, input: ExpenseInput, receipt: Receipt | null, currency: string, submissionId: string): Promise<{ id: string }> {
  return db.transaction(async (tx) => {
    await claimSubmission(tx, submissionId);
    const [row] = await tx
      .insert(expenses)
      .values({ ...columns(input), receiptKey: receipt?.key ?? null, receiptName: receipt?.name ?? null, receiptMime: receipt?.type ?? null, recordedById: actor.id })
      .returning({ id: expenses.id });
    await audit(tx, actor, { action: "expense.create", entityType: "expense", entityId: row.id, summary: `Recorded an expense: ${describe(input, currency)}${receipt ? " (with receipt)" : ""}` });
    return row;
  });
}

/** Edits an expense; `receipt` replaces the attached file (the earlier file stays in storage). */
export async function updateExpense(actor: Actor, id: string, input: ExpenseInput, receipt: Receipt | null, currency: string): Promise<void> {
  await db.transaction(async (tx) => {
    const [before] = await tx
      .select({
        expenseDate: expenses.expenseDate,
        category: expenses.category,
        amount: expenses.amount,
        paymentMethod: expenses.paymentMethod,
        description: expenses.description,
        paidTo: expenses.paidTo,
        reference: expenses.reference,
        receiptKey: expenses.receiptKey,
        receiptName: expenses.receiptName,
        receiptMime: expenses.receiptMime,
        deletedAt: expenses.deletedAt,
      })
      .from(expenses)
      .where(eq(expenses.id, id))
      .for("update");
    if (!before) throw new UserError("This expense no longer exists.");
    if (before.deletedAt) throw new UserError("This expense was removed, so it can no longer be edited.");

    const after = { ...columns(input), ...(receipt ? { receiptKey: receipt.key, receiptName: receipt.name, receiptMime: receipt.type } : {}) };
    const changes = diff(before, after);
    if (!Object.keys(changes).length) return;
    await tx.update(expenses).set(after).where(eq(expenses.id, id));
    await audit(tx, actor, { action: "expense.update", entityType: "expense", entityId: id, summary: `Edited an expense: ${describe(input, currency)}`, changes });
  });
}

/** Removes an expense from the books with a reason. The record stays, marked removed, for the audit trail. */
export async function removeExpense(actor: Actor, id: string, reason: string, currency: string): Promise<void> {
  await db.transaction(async (tx) => {
    const [row] = await tx
      .select({ category: expenses.category, amount: expenses.amount, expenseDate: expenses.expenseDate, description: expenses.description, deletedAt: expenses.deletedAt })
      .from(expenses)
      .where(eq(expenses.id, id))
      .for("update");
    if (!row) throw new UserError("This expense no longer exists.");
    if (row.deletedAt) throw new UserError("This expense was already removed.");
    await tx.update(expenses).set({ deletedAt: new Date(), deletedById: actor.id, deleteReason: reason }).where(eq(expenses.id, id));
    await audit(tx, actor, { action: "expense.delete", entityType: "expense", entityId: id, summary: `Removed an expense (${describe(row, currency)}): ${reason}` });
  });
}

/* ------------------------------------------------------------------ reads */

export const EXPENSES_PAGE_SIZE = 50;

export type ExpenseFilters = {
  q?: string;
  category?: ExpenseCategory;
  method?: PaymentMethod;
  from?: string;
  to?: string;
  removed: boolean;
  page: number;
};

function filterConditions(filters: ExpenseFilters): SQL[] {
  const conditions: SQL[] = [filters.removed ? isNotNull(expenses.deletedAt) : isNull(expenses.deletedAt)];
  if (filters.q) {
    const like = `%${escapeLike(filters.q)}%`;
    conditions.push(or(hasWords(expenses.description, filters.q), hasWords(expenses.paidTo, filters.q), ilike(expenses.reference, like))!);
  }
  if (filters.category) conditions.push(eq(expenses.category, filters.category));
  if (filters.method) conditions.push(eq(expenses.paymentMethod, filters.method));
  if (filters.from) conditions.push(gte(expenses.expenseDate, filters.from));
  if (filters.to) conditions.push(lte(expenses.expenseDate, filters.to));
  return conditions;
}

export async function listExpenses(filters: ExpenseFilters) {
  const where = and(...filterConditions(filters));
  const recorder = alias(staff, "recorder");
  const remover = alias(staff, "remover");
  const [rows, [totals]] = await Promise.all([
    db
      .select({
        id: expenses.id,
        expenseDate: expenses.expenseDate,
        category: expenses.category,
        amount: expenses.amount,
        paymentMethod: expenses.paymentMethod,
        description: expenses.description,
        paidTo: expenses.paidTo,
        reference: expenses.reference,
        hasReceipt: sql<boolean>`${expenses.receiptKey} is not null`,
        receiptName: expenses.receiptName,
        recordedByName: recorder.fullName,
        createdAt: expenses.createdAt,
        deletedAt: expenses.deletedAt,
        deletedByName: remover.fullName,
        deleteReason: expenses.deleteReason,
      })
      .from(expenses)
      .leftJoin(recorder, eq(recorder.id, expenses.recordedById))
      .leftJoin(remover, eq(remover.id, expenses.deletedById))
      .where(where)
      .orderBy(desc(expenses.expenseDate), desc(expenses.createdAt))
      .limit(EXPENSES_PAGE_SIZE)
      .offset((filters.page - 1) * EXPENSES_PAGE_SIZE),
    db
      .select({ count: sql<number>`count(*)::int`, amount: sql<string>`coalesce(sum(${expenses.amount}), 0)` })
      .from(expenses)
      .where(where),
  ]);
  return { rows, total: totals.count, amount: totals.amount };
}

export type ExpenseRow = Awaited<ReturnType<typeof listExpenses>>["rows"][number];

/** Totals for the cards above the list: this month, last month, this year and receipts not attached this year. */
export async function expenseSummary(today: string) {
  const monthStart = startOfMonth(today);
  const lastMonthStart = addMonths(monthStart, -1);
  const yearStart = startOfYear(today);
  const earliest = lastMonthStart < yearStart ? lastMonthStart : yearStart;
  const amountWhere = (condition: SQL) => sql<string>`coalesce(sum(${expenses.amount}) filter (where ${condition}), 0)`;
  const [row] = await db
    .select({
      thisMonth: amountWhere(gte(expenses.expenseDate, monthStart)),
      lastMonth: amountWhere(and(gte(expenses.expenseDate, lastMonthStart), lt(expenses.expenseDate, monthStart))!),
      thisYear: amountWhere(gte(expenses.expenseDate, yearStart)),
      withoutReceipt: sql<number>`(count(*) filter (where ${and(gte(expenses.expenseDate, yearStart), isNull(expenses.receiptKey))}))::int`,
    })
    .from(expenses)
    .where(and(isNull(expenses.deletedAt), gte(expenses.expenseDate, earliest)));
  return row;
}

export type ExpenseReport = {
  year: number;
  /** Categories with spending in the year, largest first. */
  categories: { category: ExpenseCategory; amount: string; share: number }[];
  months: { month: number; amount: string; count: number; byCategory: Partial<Record<ExpenseCategory, string>> }[];
  amount: string;
  count: number;
};

/** One year of expenses, month by month and category by category. */
export async function expenseReport(year: number): Promise<ExpenseReport> {
  const rows = await db
    .select({
      month: sql<number>`extract(month from ${expenses.expenseDate})::int`.as("month"),
      category: expenses.category,
      amount: sql<string>`sum(${expenses.amount})`,
      count: sql<number>`count(*)::int`,
    })
    .from(expenses)
    .where(and(isNull(expenses.deletedAt), gte(expenses.expenseDate, `${year}-01-01`), lte(expenses.expenseDate, `${year}-12-31`)))
    .groupBy(sql`"month"`, expenses.category);

  const amount = sum(rows.map((r) => r.amount));
  const byCategory = new Map<ExpenseCategory, string[]>();
  for (const r of rows) byCategory.set(r.category, [...(byCategory.get(r.category) ?? []), r.amount]);
  const categories = [...byCategory]
    .map(([category, amounts]) => ({ category, amount: sum(amounts).toFixed(2) }))
    .sort((a, b) => money(b.amount).comparedTo(money(a.amount)))
    .map((c) => ({ ...c, share: amount.isZero() ? 0 : money(c.amount).div(amount).toNumber() }));
  const months = Array.from({ length: 12 }, (_, i) => {
    const inMonth = rows.filter((r) => r.month === i + 1);
    return {
      month: i + 1,
      amount: sum(inMonth.map((r) => r.amount)).toFixed(2),
      count: inMonth.reduce((n, r) => n + r.count, 0),
      byCategory: Object.fromEntries(inMonth.map((r) => [r.category, r.amount])),
    };
  });
  return { year, categories, months, amount: amount.toFixed(2), count: rows.reduce((n, r) => n + r.count, 0) };
}

/** Each year with expenses, latest first, for the yearly comparison. */
export async function expenseYears(): Promise<{ year: number; amount: string; count: number }[]> {
  return db
    .select({ year: sql<number>`extract(year from ${expenses.expenseDate})::int`.as("year"), amount: sql<string>`sum(${expenses.amount})`, count: sql<number>`count(*)::int` })
    .from(expenses)
    .where(isNull(expenses.deletedAt))
    .groupBy(sql`"year"`)
    .orderBy(sql`"year" desc`);
}

export async function getReceipt(id: string): Promise<Receipt | null> {
  const [row] = await db.select({ key: expenses.receiptKey, name: expenses.receiptName, type: expenses.receiptMime }).from(expenses).where(eq(expenses.id, id));
  if (!row?.key || !row.name || !row.type) return null;
  return { key: row.key, name: row.name, type: row.type };
}
