import { and, asc, desc, eq, gt, gte, isNull, lt, lte, ne, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/lib/db";
import { discounts, invoiceItems, invoices, patients, payments, staff, treatmentRecords, visits } from "@/lib/db/schema";
import type { InvoiceFilter, PaymentMethod } from "@/lib/billing";
import { addDays, rangeToUtc } from "@/lib/dates";
import { escapeLike, phoneVariants } from "@/lib/search-query";

const creator = alias(staff, "creator");
const voider = alias(staff, "voider");
const authorizer = alias(staff, "authorizer");

/** Matches the patient's name, ID or phone. */
function patientMatch(q: string): SQL[] {
  const like = `%${escapeLike(q.toLowerCase())}%`;
  return [sql`${patients.searchText} like ${like}`, ...phoneVariants(q).map((v) => sql`${patients.searchText} like ${`%${v}%`}`)];
}

/* ---------------------------------------------------------------- invoices */

export type InvoiceFilters = { q?: string; status?: InvoiceFilter; from?: string; to?: string; dentistId?: string; page: number };
export const INVOICES_PAGE_SIZE = 50;

function invoiceStatusCondition(status: InvoiceFilter | undefined, today: string): SQL | undefined {
  if (!status) return undefined;
  if (status === "open") return and(ne(invoices.status, "void"), gt(invoices.balance, "0"));
  if (status === "overdue") return and(ne(invoices.status, "void"), gt(invoices.balance, "0"), lt(invoices.dueDate, today));
  return eq(invoices.status, status);
}

export async function listInvoices(filters: InvoiceFilters, today: string) {
  const like = filters.q ? `%${escapeLike(filters.q.toLowerCase())}%` : null;
  const where = and(
    filters.q && like
      ? or(
          sql`lower(${invoices.invoiceNumber}) like ${like}`,
          ...patientMatch(filters.q),
          sql`exists (select 1 from ${payments} p where p.invoice_id = ${invoices.id} and (lower(p.receipt_number) like ${like} or lower(p.reference) like ${like}))`,
        )
      : undefined,
    filters.from ? gte(invoices.issueDate, filters.from) : undefined,
    filters.to ? lte(invoices.issueDate, filters.to) : undefined,
    filters.dentistId ? eq(invoices.dentistId, filters.dentistId) : undefined,
    invoiceStatusCondition(filters.status, today),
  );
  const [rows, [summary]] = await Promise.all([
    db
      .select({
        id: invoices.id,
        invoiceNumber: invoices.invoiceNumber,
        issueDate: invoices.issueDate,
        dueDate: invoices.dueDate,
        status: invoices.status,
        total: invoices.total,
        amountPaid: invoices.amountPaid,
        balance: invoices.balance,
        patientId: patients.id,
        patientName: patients.fullName,
        patientCode: patients.patientCode,
        dentistName: staff.fullName,
        items: sql<string | null>`(select string_agg(ii.description, ', ' order by ii.sort_order) from ${invoiceItems} ii where ii.invoice_id = ${invoices.id})`,
      })
      .from(invoices)
      .innerJoin(patients, eq(patients.id, invoices.patientId))
      .leftJoin(staff, eq(staff.id, invoices.dentistId))
      .where(where)
      .orderBy(desc(invoices.issueDate), desc(invoices.createdAt))
      .limit(INVOICES_PAGE_SIZE)
      .offset((filters.page - 1) * INVOICES_PAGE_SIZE),
    db
      .select({
        count: sql<number>`count(*)::int`,
        billed: sql<string>`coalesce(sum(${invoices.total}) filter (where ${invoices.status} <> 'void'), 0)`,
        paid: sql<string>`coalesce(sum(${invoices.amountPaid}) filter (where ${invoices.status} <> 'void'), 0)`,
        outstanding: sql<string>`coalesce(sum(${invoices.balance}) filter (where ${invoices.status} <> 'void'), 0)`,
        discounts: sql<string>`coalesce(sum(${invoices.itemDiscountTotal} + ${invoices.invoiceDiscountAmount}) filter (where ${invoices.status} <> 'void'), 0)`,
        voided: sql<number>`count(*) filter (where ${invoices.status} = 'void')::int`,
      })
      .from(invoices)
      .innerJoin(patients, eq(patients.id, invoices.patientId))
      .where(where),
  ]);
  return { rows, summary };
}

export type InvoiceListRow = Awaited<ReturnType<typeof listInvoices>>["rows"][number];

export async function getInvoice(id: string) {
  const [invoice] = await db
    .select({
      id: invoices.id,
      invoiceNumber: invoices.invoiceNumber,
      patientId: invoices.patientId,
      visitId: invoices.visitId,
      dentistId: invoices.dentistId,
      issueDate: invoices.issueDate,
      dueDate: invoices.dueDate,
      subtotal: invoices.subtotal,
      itemDiscountTotal: invoices.itemDiscountTotal,
      invoiceDiscountKind: invoices.invoiceDiscountKind,
      invoiceDiscountValue: invoices.invoiceDiscountValue,
      invoiceDiscountAmount: invoices.invoiceDiscountAmount,
      total: invoices.total,
      amountPaid: invoices.amountPaid,
      balance: invoices.balance,
      status: invoices.status,
      notes: invoices.notes,
      voidedAt: invoices.voidedAt,
      voidReason: invoices.voidReason,
      createdAt: invoices.createdAt,
      updatedAt: invoices.updatedAt,
      patient: {
        fullName: patients.fullName,
        patientCode: patients.patientCode,
        phone: patients.phone,
        whatsapp: patients.whatsapp,
        email: patients.email,
        address: patients.address,
        city: patients.city,
        archived: sql<boolean>`${patients.deletedAt} is not null`,
      },
      dentistName: staff.fullName,
      createdByName: creator.fullName,
      voidedByName: voider.fullName,
      visitDate: visits.visitDate,
    })
    .from(invoices)
    .innerJoin(patients, eq(patients.id, invoices.patientId))
    .leftJoin(staff, eq(staff.id, invoices.dentistId))
    .leftJoin(creator, eq(creator.id, invoices.createdById))
    .leftJoin(voider, eq(voider.id, invoices.voidedById))
    .leftJoin(visits, eq(visits.id, invoices.visitId))
    .where(eq(invoices.id, id));
  if (!invoice) return null;
  const [items, invoicePayments, register] = await Promise.all([
    db
      .select({
        id: invoiceItems.id,
        treatmentId: invoiceItems.treatmentId,
        treatmentRecordId: invoiceItems.treatmentRecordId,
        description: invoiceItems.description,
        toothNumbers: invoiceItems.toothNumbers,
        quantity: invoiceItems.quantity,
        unitPrice: invoiceItems.unitPrice,
        discountKind: invoiceItems.discountKind,
        discountValue: invoiceItems.discountValue,
        discountAmount: invoiceItems.discountAmount,
        lineTotal: invoiceItems.lineTotal,
        performedOn: treatmentRecords.performedOn,
      })
      .from(invoiceItems)
      .leftJoin(treatmentRecords, eq(treatmentRecords.id, invoiceItems.treatmentRecordId))
      .where(eq(invoiceItems.invoiceId, id))
      .orderBy(asc(invoiceItems.sortOrder)),
    db
      .select({
        id: payments.id,
        receiptNumber: payments.receiptNumber,
        amount: payments.amount,
        method: payments.method,
        reference: payments.reference,
        paidAt: payments.paidAt,
        notes: payments.notes,
        status: payments.status,
        voidedAt: payments.voidedAt,
        voidReason: payments.voidReason,
        receivedByName: staff.fullName,
        voidedByName: voider.fullName,
      })
      .from(payments)
      .leftJoin(staff, eq(staff.id, payments.receivedById))
      .leftJoin(voider, eq(voider.id, payments.voidedById))
      .where(eq(payments.invoiceId, id))
      .orderBy(asc(payments.paidAt), asc(payments.createdAt)),
    db
      .select({
        id: discounts.id,
        scope: discounts.scope,
        kind: discounts.kind,
        value: discounts.value,
        amount: discounts.amount,
        description: discounts.description,
        reason: discounts.reason,
        createdAt: discounts.createdAt,
        supersededAt: discounts.supersededAt,
        authorizedById: discounts.authorizedById,
        authorizedByName: authorizer.fullName,
        createdByName: creator.fullName,
      })
      .from(discounts)
      .innerJoin(authorizer, eq(authorizer.id, discounts.authorizedById))
      .leftJoin(creator, eq(creator.id, discounts.createdById))
      .where(eq(discounts.invoiceId, id))
      .orderBy(asc(discounts.createdAt)),
  ]);
  return { ...invoice, items, payments: invoicePayments, discounts: register };
}

export type InvoiceDetail = NonNullable<Awaited<ReturnType<typeof getInvoice>>>;

/* ---------------------------------------------------------------- payments */

export type PaymentFilters = { q?: string; method?: PaymentMethod; status?: "completed" | "void"; from: string; to: string; page: number };
export const PAYMENTS_PAGE_SIZE = 50;

export async function listPayments(filters: PaymentFilters, timeZone: string) {
  const { start, end } = rangeToUtc(filters.from, filters.to, timeZone);
  const like = filters.q ? `%${escapeLike(filters.q.toLowerCase())}%` : null;
  const base = and(
    gte(payments.paidAt, start),
    lt(payments.paidAt, end),
    filters.q && like
      ? or(sql`lower(${payments.receiptNumber}) like ${like}`, sql`lower(${payments.reference}) like ${like}`, sql`lower(${invoices.invoiceNumber}) like ${like}`, ...patientMatch(filters.q))
      : undefined,
    filters.method ? eq(payments.method, filters.method) : undefined,
  );
  const where = and(base, filters.status ? eq(payments.status, filters.status) : undefined);
  const [rows, byMethod, [summary]] = await Promise.all([
    db
      .select({
        id: payments.id,
        receiptNumber: payments.receiptNumber,
        paidAt: payments.paidAt,
        amount: payments.amount,
        method: payments.method,
        reference: payments.reference,
        status: payments.status,
        voidReason: payments.voidReason,
        invoiceId: invoices.id,
        invoiceNumber: invoices.invoiceNumber,
        patientId: patients.id,
        patientName: patients.fullName,
        patientCode: patients.patientCode,
        receivedByName: staff.fullName,
      })
      .from(payments)
      .innerJoin(invoices, eq(invoices.id, payments.invoiceId))
      .innerJoin(patients, eq(patients.id, payments.patientId))
      .leftJoin(staff, eq(staff.id, payments.receivedById))
      .where(where)
      .orderBy(desc(payments.paidAt), desc(payments.createdAt))
      .limit(PAYMENTS_PAGE_SIZE)
      .offset((filters.page - 1) * PAYMENTS_PAGE_SIZE),
    db
      .select({ method: payments.method, amount: sql<string>`sum(${payments.amount})`, count: sql<number>`count(*)::int` })
      .from(payments)
      .innerJoin(invoices, eq(invoices.id, payments.invoiceId))
      .innerJoin(patients, eq(patients.id, payments.patientId))
      .where(and(base, eq(payments.status, "completed")))
      .groupBy(payments.method)
      .orderBy(desc(sql`sum(${payments.amount})`)),
    db
      .select({
        count: sql<number>`count(*)::int`,
        collected: sql<string>`coalesce(sum(${payments.amount}) filter (where ${payments.status} = 'completed'), 0)`,
        receipts: sql<number>`count(*) filter (where ${payments.status} = 'completed')::int`,
        voidedAmount: sql<string>`coalesce(sum(${payments.amount}) filter (where ${payments.status} = 'void'), 0)`,
        voided: sql<number>`count(*) filter (where ${payments.status} = 'void')::int`,
      })
      .from(payments)
      .innerJoin(invoices, eq(invoices.id, payments.invoiceId))
      .innerJoin(patients, eq(patients.id, payments.patientId))
      .where(where),
  ]);
  return { rows, byMethod, summary };
}

/** The latest payments, void ones included, for the dashboard. */
export async function listRecentPayments(limit: number) {
  return db
    .select({
      id: payments.id,
      receiptNumber: payments.receiptNumber,
      paidAt: payments.paidAt,
      amount: payments.amount,
      method: payments.method,
      status: payments.status,
      invoiceId: payments.invoiceId,
      patientName: patients.fullName,
      patientCode: patients.patientCode,
    })
    .from(payments)
    .innerJoin(patients, eq(patients.id, payments.patientId))
    .orderBy(desc(payments.paidAt), desc(payments.createdAt))
    .limit(limit);
}

/* ------------------------------------------------------------- outstanding */

export const OUTSTANDING_PAGE_SIZE = 50;

export const openInvoices = and(ne(invoices.status, "void"), gt(invoices.balance, "0"));

/** The balance and number of open invoices by age in days since they were issued. */
export function agedBalances(today: string) {
  const aged = (fromDays: number, toDays: number | null) =>
    sql`${invoices.issueDate} <= ${addDays(today, -fromDays)}${toDays === null ? sql`` : sql` and ${invoices.issueDate} >= ${addDays(today, -toDays)}`}`;
  const amount = (age: SQL) => sql<string>`coalesce(sum(${invoices.balance}) filter (where ${age}), 0)`;
  const count = (age: SQL) => sql<number>`(count(*) filter (where ${age}))::int`;
  const ages = { current: aged(0, 30), days31to60: aged(31, 60), days61to90: aged(61, 90), over90: aged(91, null) };
  return {
    amounts: { current: amount(ages.current), days31to60: amount(ages.days31to60), days61to90: amount(ages.days61to90), over90: amount(ages.over90) },
    counts: { current: count(ages.current), days31to60: count(ages.days31to60), days61to90: count(ages.days61to90), over90: count(ages.over90) },
  };
}

/** Patients who owe money, with the balance aged by invoice date. */
export async function listOutstanding(filters: { q?: string; page: number }, today: string) {
  const where = and(openInvoices, filters.q ? or(...patientMatch(filters.q)) : undefined);
  const buckets = agedBalances(today).amounts;
  const [rows, [summary]] = await Promise.all([
    db
      .select({
        patientId: patients.id,
        patientName: patients.fullName,
        patientCode: patients.patientCode,
        phone: patients.phone,
        whatsapp: patients.whatsapp,
        archived: sql<boolean>`${patients.deletedAt} is not null`,
        invoices: sql<number>`count(*)::int`,
        invoiceNumbers: sql<string>`string_agg(${invoices.invoiceNumber}, ', ' order by ${invoices.issueDate})`,
        oldest: sql<string>`min(${invoices.issueDate})`,
        balance: sql<string>`sum(${invoices.balance})`,
        ...buckets,
      })
      .from(invoices)
      .innerJoin(patients, eq(patients.id, invoices.patientId))
      .where(where)
      .groupBy(patients.id)
      .orderBy(desc(sql`sum(${invoices.balance})`), asc(patients.fullName))
      .limit(OUTSTANDING_PAGE_SIZE)
      .offset((filters.page - 1) * OUTSTANDING_PAGE_SIZE),
    db
      .select({
        patients: sql<number>`count(distinct ${invoices.patientId})::int`,
        invoices: sql<number>`count(*)::int`,
        balance: sql<string>`coalesce(sum(${invoices.balance}), 0)`,
        ...buckets,
      })
      .from(invoices)
      .innerJoin(patients, eq(patients.id, invoices.patientId))
      .where(where),
  ]);
  return { rows, summary };
}

/* --------------------------------------------------------------- discounts */

export const DISCOUNTS_PAGE_SIZE = 50;

export async function listDiscountRegister(filters: { from: string; to: string; authorizerId?: string; page: number }, timeZone: string) {
  const { start, end } = rangeToUtc(filters.from, filters.to, timeZone);
  const where = and(gte(discounts.createdAt, start), lt(discounts.createdAt, end), filters.authorizerId ? eq(discounts.authorizedById, filters.authorizerId) : undefined);
  const active = and(isNull(discounts.supersededAt), ne(invoices.status, "void"));
  const [rows, byAuthorizer, [summary]] = await Promise.all([
    db
      .select({
        id: discounts.id,
        createdAt: discounts.createdAt,
        scope: discounts.scope,
        kind: discounts.kind,
        value: discounts.value,
        amount: discounts.amount,
        description: discounts.description,
        reason: discounts.reason,
        supersededAt: discounts.supersededAt,
        invoiceId: invoices.id,
        invoiceNumber: invoices.invoiceNumber,
        invoiceStatus: invoices.status,
        patientId: patients.id,
        patientName: patients.fullName,
        patientCode: patients.patientCode,
        authorizedByName: authorizer.fullName,
        createdByName: creator.fullName,
      })
      .from(discounts)
      .innerJoin(invoices, eq(invoices.id, discounts.invoiceId))
      .innerJoin(patients, eq(patients.id, discounts.patientId))
      .innerJoin(authorizer, eq(authorizer.id, discounts.authorizedById))
      .leftJoin(creator, eq(creator.id, discounts.createdById))
      .where(where)
      .orderBy(desc(discounts.createdAt))
      .limit(DISCOUNTS_PAGE_SIZE)
      .offset((filters.page - 1) * DISCOUNTS_PAGE_SIZE),
    db
      .select({ name: authorizer.fullName, amount: sql<string>`sum(${discounts.amount})`, count: sql<number>`count(*)::int` })
      .from(discounts)
      .innerJoin(invoices, eq(invoices.id, discounts.invoiceId))
      .innerJoin(authorizer, eq(authorizer.id, discounts.authorizedById))
      .where(and(where, active))
      .groupBy(authorizer.fullName)
      .orderBy(desc(sql`sum(${discounts.amount})`)),
    db
      .select({
        count: sql<number>`count(*)::int`,
        amount: sql<string>`coalesce(sum(${discounts.amount}) filter (where ${discounts.supersededAt} is null and ${invoices.status} <> 'void'), 0)`,
        superseded: sql<number>`count(*) filter (where ${discounts.supersededAt} is not null or ${invoices.status} = 'void')::int`,
      })
      .from(discounts)
      .innerJoin(invoices, eq(invoices.id, discounts.invoiceId))
      .where(where),
  ]);
  return { rows, byAuthorizer, summary };
}

/* ----------------------------------------------------------------- patient */

export async function listPatientInvoices(patientId: string) {
  return db
    .select({
      id: invoices.id,
      invoiceNumber: invoices.invoiceNumber,
      issueDate: invoices.issueDate,
      dueDate: invoices.dueDate,
      status: invoices.status,
      total: invoices.total,
      amountPaid: invoices.amountPaid,
      balance: invoices.balance,
      discount: sql<string>`${invoices.itemDiscountTotal} + ${invoices.invoiceDiscountAmount}`,
      items: sql<string | null>`string_agg(${invoiceItems.description}, ', ' order by ${invoiceItems.sortOrder})`,
    })
    .from(invoices)
    .leftJoin(invoiceItems, eq(invoiceItems.invoiceId, invoices.id))
    .where(eq(invoices.patientId, patientId))
    .groupBy(invoices.id)
    .orderBy(desc(invoices.issueDate), desc(invoices.createdAt));
}

export async function listPatientPayments(patientId: string) {
  return db
    .select({
      id: payments.id,
      receiptNumber: payments.receiptNumber,
      paidAt: payments.paidAt,
      amount: payments.amount,
      method: payments.method,
      reference: payments.reference,
      status: payments.status,
      voidReason: payments.voidReason,
      invoiceId: invoices.id,
      invoiceNumber: invoices.invoiceNumber,
      receivedByName: staff.fullName,
    })
    .from(payments)
    .innerJoin(invoices, eq(invoices.id, payments.invoiceId))
    .leftJoin(staff, eq(staff.id, payments.receivedById))
    .where(eq(payments.patientId, patientId))
    .orderBy(desc(payments.paidAt), desc(payments.createdAt));
}

/** Invoices of the patient that still have a balance, oldest first (the order payments are applied). */
export async function listOpenInvoices(patientId: string) {
  return db
    .select({ id: invoices.id, invoiceNumber: invoices.invoiceNumber, issueDate: invoices.issueDate, dueDate: invoices.dueDate, total: invoices.total, amountPaid: invoices.amountPaid, balance: invoices.balance })
    .from(invoices)
    .where(and(eq(invoices.patientId, patientId), ne(invoices.status, "void"), gt(invoices.balance, "0")))
    .orderBy(asc(invoices.issueDate), asc(invoices.createdAt));
}

export type OpenInvoice = Awaited<ReturnType<typeof listOpenInvoices>>[number];

/**
 * Treatment records of the patient that can go on an invoice: not billed on any invoice that is still
 * valid, apart from `invoiceId` itself when an invoice is being corrected.
 */
export async function listBillableRecords(patientId: string, invoiceId?: string) {
  return db
    .select({
      id: treatmentRecords.id,
      visitId: treatmentRecords.visitId,
      treatmentId: treatmentRecords.treatmentId,
      treatmentName: treatmentRecords.treatmentName,
      toothNumbers: treatmentRecords.toothNumbers,
      performedOn: treatmentRecords.performedOn,
      status: treatmentRecords.status,
      cost: treatmentRecords.cost,
      dentistId: treatmentRecords.dentistId,
      dentistName: staff.fullName,
    })
    .from(treatmentRecords)
    .innerJoin(staff, eq(staff.id, treatmentRecords.dentistId))
    .where(
      and(
        eq(treatmentRecords.patientId, patientId),
        sql`not exists (select 1 from ${invoiceItems} ii join ${invoices} i on i.id = ii.invoice_id where ii.treatment_record_id = ${treatmentRecords.id} and i.status <> 'void'${invoiceId ? sql` and i.id <> ${invoiceId}` : sql``})`,
      ),
    )
    .orderBy(asc(treatmentRecords.performedOn), asc(treatmentRecords.createdAt));
}

export type BillableRecord = Awaited<ReturnType<typeof listBillableRecords>>[number];
