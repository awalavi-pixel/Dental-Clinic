import { and, desc, eq, gte, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  appointments,
  expenses,
  inventory,
  invoices,
  patients,
  payments,
  prescriptionItems,
  prescriptions,
  staff,
  treatmentRecords,
  visits,
} from "@/lib/db/schema";
import { ROLE_LABELS, type Permission } from "@/lib/permissions";
import type { SearchResponse, SearchResult } from "@/lib/search-types";
import { endOfMonth, formatDate, formatDateTime, isDateString, rangeToUtc, toZoned } from "@/lib/dates";
import { formatMoney, formatQuantity } from "@/lib/money";
import { expenseCategoryLabels } from "@/lib/labels";

export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

function monthIndex(token: string): number {
  return token.length >= 3 ? MONTHS.findIndex((m) => m.startsWith(token)) : -1;
}

/** Recognises "December 2026", "dec 2026", "2026-12", "12/2026" → first and last day of that month. */
export function parseMonth(q: string): { from: string; to: string; label: string } | null {
  const s = q.trim().toLowerCase();
  let year: number | null = null;
  let month: number | null = null;
  const named = /^([a-z]{3,9})\.?\s+(\d{4})$/.exec(s);
  if (named && monthIndex(named[1]) >= 0) {
    month = monthIndex(named[1]) + 1;
    year = Number(named[2]);
  }
  const iso = /^(\d{4})-(\d{1,2})$/.exec(s);
  if (iso) {
    year = Number(iso[1]);
    month = Number(iso[2]);
  }
  const slash = /^(\d{1,2})\/(\d{4})$/.exec(s);
  if (slash) {
    month = Number(slash[1]);
    year = Number(slash[2]);
  }
  if (!year || !month || month < 1 || month > 12 || year < 1900 || year > 2200) return null;
  const from = `${year}-${String(month).padStart(2, "0")}-01`;
  return { from, to: endOfMonth(from), label: formatDate(from, "month") };
}

/** Recognises "2026-12-20", "20/12/2026" and "20 Dec 2026". */
export function parseDay(q: string): string | null {
  const s = q.trim().toLowerCase();
  if (isDateString(s)) return s;
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  if (dmy) {
    const d = `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
    return isDateString(d) ? d : null;
  }
  const named = /^(\d{1,2})\s+([a-z]{3,9})\.?\s+(\d{4})$/.exec(s);
  if (named) {
    const idx = monthIndex(named[2]);
    if (idx < 0) return null;
    const d = `${named[3]}-${String(idx + 1).padStart(2, "0")}-${named[1].padStart(2, "0")}`;
    return isDateString(d) ? d : null;
  }
  return null;
}

/** "age 35", "35 years", "35 yrs", "35y" → 35 */
export function parseAge(q: string): number | null {
  const m = /^(?:age\s*:?\s*(\d{1,3})|(\d{1,3})\s*(?:y|yr|yrs|year|years)(?:\s+old)?)$/i.exec(q.trim());
  const n = m ? Number(m[1] ?? m[2]) : NaN;
  return Number.isInteger(n) && n >= 0 && n <= 120 ? n : null;
}

/** Digit variants so "0334…", "92334…" and "+92 334…" all find the same number. */
export function phoneVariants(q: string): string[] {
  const d = q.replace(/\D/g, "");
  if (d.length < 3 || d.length !== q.replace(/[\s()+-]/g, "").length) return [];
  const variants = new Set([d]);
  if (d.startsWith("92") && d.length > 4) variants.add(`0${d.slice(2)}`);
  if (d.startsWith("0") && d.length > 3) variants.add(`92${d.slice(1)}`);
  return [...variants];
}

/** WHERE clause shared by global search and the patient directory's free-text search. */
export type PatientSearchContext = { today: string; timeZone: string };

/** Active records, plus an archived or merged one when its exact patient ID is searched (old paper cards). */
export function activeOrExactCode(q: string | undefined): SQL {
  return q ? or(isNull(patients.deletedAt), sql`lower(${patients.patientCode}) = lower(${q.trim()})`)! : isNull(patients.deletedAt);
}

/**
 * Matches patients on any identifying text (name, ID, phone in local or international form, email,
 * address, CNIC, guardian), an age ("age 35"), a date or month ("December 2026": registration,
 * visit or appointment in that period), treatment names, invoice and receipt numbers, payment
 * references and the assigned dentist's name.
 */
export function patientTextCondition(q: string, ctx: PatientSearchContext): SQL {
  const like = `%${escapeLike(q.toLowerCase())}%`;
  const conditions: SQL[] = [sql`${patients.searchText} like ${like}`];
  for (const v of phoneVariants(q)) conditions.push(sql`${patients.searchText} like ${`%${v}%`}`);
  const age = parseAge(q);
  if (age !== null) {
    conditions.push(
      sql`(${patients.dateOfBirth} is not null and date_part('year', age(${ctx.today}::date, ${patients.dateOfBirth})) = ${age})`,
    );
  }
  const day = parseDay(q);
  const range = parseMonth(q) ?? (day ? { from: day, to: day } : null);
  if (range) {
    conditions.push(
      sql`${patients.registrationDate} between ${range.from} and ${range.to}`,
      sql`exists (select 1 from ${visits} v where v.patient_id = ${patients.id} and v.visit_date between ${range.from} and ${range.to})`,
      sql`exists (select 1 from ${appointments} a where a.patient_id = ${patients.id} and (a.starts_at at time zone ${ctx.timeZone})::date between ${range.from} and ${range.to})`,
    );
  }
  conditions.push(
    sql`exists (select 1 from ${treatmentRecords} tr where tr.patient_id = ${patients.id} and tr.treatment_name ilike ${like})`,
    sql`exists (select 1 from ${invoices} i where i.patient_id = ${patients.id} and i.invoice_number ilike ${like})`,
    sql`exists (select 1 from ${payments} p where p.patient_id = ${patients.id} and (p.receipt_number ilike ${like} or p.reference ilike ${like}))`,
    sql`exists (select 1 from ${staff} s where s.id = ${patients.assignedDentistId} and s.full_name ilike ${like})`,
  );
  return or(...conditions)!;
}

type Ctx = { permissions: Permission[]; timeZone: string; today: string; currency: string };

export async function searchEverything(rawQuery: string, ctx: Ctx): Promise<SearchResponse> {
  const q = rawQuery.trim().replace(/\s+/g, " ").slice(0, 100);
  const can = (p: Permission) => ctx.permissions.includes(p);
  const results: SearchResult[] = [];
  let directHref: string | null = null;
  if (q.length < 2) return { query: q, directHref, results };
  const like = `%${escapeLike(q)}%`;

  /* --- date phrases become shortcuts into the filtered lists --- */
  const month = parseMonth(q);
  const day = parseDay(q);
  const range = month ?? (day ? { from: day, to: day, label: formatDate(day) } : null);
  if (range) {
    if (can("appointments.view")) {
      const { start, end } = rangeToUtc(range.from, range.to, ctx.timeZone);
      const [{ n }] = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(appointments)
        .where(and(gte(appointments.startsAt, start), sql`${appointments.startsAt} < ${end}`));
      results.push({
        id: `appt-range-${range.from}`,
        group: "Appointments",
        title: `Appointments · ${range.label}`,
        subtitle: `${n} appointment${n === 1 ? "" : "s"}`,
        href: `/appointments?from=${range.from}&to=${range.to}`,
      });
    }
    if (can("patients.view")) {
      const [{ n }] = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(patients)
        .where(and(isNull(patients.deletedAt), sql`${patients.registrationDate} between ${range.from} and ${range.to}`));
      results.push({
        id: `pt-range-${range.from}`,
        group: "Patients",
        title: `Registered · ${range.label}`,
        subtitle: `${n} new patient${n === 1 ? "" : "s"}`,
        href: `/patients?regFrom=${range.from}&regTo=${range.to}`,
      });
    }
    if (can("medical.view")) {
      results.push({
        id: `tr-range-${range.from}`,
        group: "Treatments",
        title: `Treatments · ${range.label}`,
        subtitle: "Procedures performed in this period",
        href: `/treatments?from=${range.from}&to=${range.to}`,
      });
    }
    if (can("billing.view")) {
      results.push({
        id: `inv-range-${range.from}`,
        group: "Invoices",
        title: `Invoices · ${range.label}`,
        subtitle: "Invoices issued in this period",
        href: `/billing?from=${range.from}&to=${range.to}`,
      });
    }
  }

  /* --- patients --- */
  let patientRows: { id: string; code: string; name: string; phone: string }[] = [];
  if (can("patients.view")) {
    patientRows = await db
      .select({ id: patients.id, code: patients.patientCode, name: patients.fullName, phone: patients.phone })
      .from(patients)
      .where(and(activeOrExactCode(q), patientTextCondition(q, ctx)))
      .orderBy(sql`(${patients.patientCode} ilike ${q}) desc`, sql`word_similarity(${q}, ${patients.fullName}) desc`, patients.fullName)
      .limit(8);
    const exact = patientRows.find((p) => p.code.toLowerCase() === q.toLowerCase());
    if (exact) directHref = `/patients/${exact.id}`;
    for (const p of patientRows) {
      results.push({ id: p.id, group: "Patients", title: p.name, subtitle: `${p.code} · ${p.phone}`, href: `/patients/${p.id}` });
    }
  }
  const topIds = patientRows.slice(0, 3).map((p) => p.id);
  const nameById = new Map(patientRows.map((p) => [p.id, p.name]));

  /* --- appointments for matched patients --- */
  if (can("appointments.view") && topIds.length) {
    const rows = await db
      .select({ id: appointments.id, patientId: appointments.patientId, startsAt: appointments.startsAt, status: appointments.status })
      .from(appointments)
      .where(
        and(
          inArray(appointments.patientId, topIds),
          gte(appointments.startsAt, rangeToUtc(ctx.today, ctx.today, ctx.timeZone).start),
          inArray(appointments.status, ["scheduled", "confirmed", "arrived", "in_treatment"]),
        ),
      )
      .orderBy(appointments.startsAt)
      .limit(5);
    for (const a of rows) {
      results.push({
        id: a.id,
        group: "Appointments",
        title: `${nameById.get(a.patientId)} · upcoming`,
        subtitle: formatDateTime(a.startsAt, ctx.timeZone),
        href: `/appointments/${a.id}`,
      });
    }
  }

  /* --- treatments: by procedure name, plus history of matched patients --- */
  if (can("medical.view")) {
    const rows = await db
      .select({
        id: treatmentRecords.id,
        patientId: treatmentRecords.patientId,
        name: treatmentRecords.treatmentName,
        on: treatmentRecords.performedOn,
        patientName: patients.fullName,
        code: patients.patientCode,
      })
      .from(treatmentRecords)
      .innerJoin(patients, and(eq(patients.id, treatmentRecords.patientId), isNull(patients.deletedAt)))
      .where(or(ilike(treatmentRecords.treatmentName, like), topIds.length ? inArray(treatmentRecords.patientId, topIds) : undefined))
      .orderBy(desc(treatmentRecords.performedOn))
      .limit(6);
    for (const t of rows) {
      results.push({
        id: t.id,
        group: "Treatments",
        title: `${t.name}`,
        subtitle: `${t.patientName} · ${t.code}`,
        meta: formatDate(t.on),
        href: `/patients/${t.patientId}?tab=visits`,
      });
    }
  }

  /* --- invoices and payments --- */
  if (can("billing.view")) {
    const invRows = await db
      .select({ id: invoices.id, number: invoices.invoiceNumber, balance: invoices.balance, total: invoices.total, name: patients.fullName, status: invoices.status })
      .from(invoices)
      .innerJoin(patients, eq(patients.id, invoices.patientId))
      .where(
        or(
          ilike(invoices.invoiceNumber, like),
          topIds.length ? and(inArray(invoices.patientId, topIds), sql`${invoices.balance} > 0`, sql`${invoices.status} <> 'void'`) : undefined,
        ),
      )
      .orderBy(desc(invoices.issueDate))
      .limit(5);
    for (const i of invRows) {
      if (i.number.toLowerCase() === q.toLowerCase()) directHref ??= `/billing/invoices/${i.id}`;
      results.push({
        id: i.id,
        group: "Invoices",
        title: `${i.number} · ${i.name}`,
        subtitle: Number(i.balance) > 0 ? `Outstanding ${formatMoney(i.balance, ctx.currency)}` : `Total ${formatMoney(i.total, ctx.currency)}`,
        href: `/billing/invoices/${i.id}`,
      });
    }
    const payRows = await db
      .select({ id: payments.id, receipt: payments.receiptNumber, amount: payments.amount, paidAt: payments.paidAt, invoiceId: payments.invoiceId, name: patients.fullName, reference: payments.reference })
      .from(payments)
      .innerJoin(patients, eq(patients.id, payments.patientId))
      .where(or(ilike(payments.receiptNumber, like), ilike(payments.reference, like), topIds.length ? inArray(payments.patientId, topIds) : undefined))
      .orderBy(desc(payments.paidAt))
      .limit(5);
    for (const p of payRows) {
      if (p.receipt.toLowerCase() === q.toLowerCase()) directHref ??= `/billing/invoices/${p.invoiceId}`;
      results.push({
        id: p.id,
        group: "Payments",
        title: `${p.receipt} · ${formatMoney(p.amount, ctx.currency)}`,
        subtitle: `${p.name}${p.reference ? ` · Ref ${p.reference}` : ""}`,
        meta: formatDate(toZoned(p.paidAt, ctx.timeZone).date),
        href: `/billing/invoices/${p.invoiceId}`,
      });
    }
  }

  /* --- prescriptions --- */
  if (can("medical.view")) {
    const rows = await db
      .selectDistinct({ id: prescriptions.id, number: prescriptions.rxNumber, on: prescriptions.issuedOn, name: patients.fullName })
      .from(prescriptions)
      .innerJoin(patients, eq(patients.id, prescriptions.patientId))
      .leftJoin(prescriptionItems, eq(prescriptionItems.prescriptionId, prescriptions.id))
      .where(
        and(
          isNull(prescriptions.deletedAt),
          or(ilike(prescriptions.rxNumber, like), ilike(prescriptionItems.medicine, like), topIds.length ? inArray(prescriptions.patientId, topIds) : undefined),
        ),
      )
      .orderBy(desc(prescriptions.issuedOn))
      .limit(5);
    for (const r of rows) {
      if (r.number.toLowerCase() === q.toLowerCase()) directHref ??= `/prescriptions/${r.id}`;
      results.push({ id: r.id, group: "Prescriptions", title: `${r.number} · ${r.name}`, meta: formatDate(r.on), href: `/prescriptions/${r.id}` });
    }
  }

  /* --- staff --- */
  if (can("staff.view")) {
    const rows = await db
      .select({ id: staff.id, name: staff.fullName, designation: staff.designation, role: staff.role })
      .from(staff)
      .where(and(isNull(staff.deletedAt), or(ilike(staff.fullName, like), ilike(staff.email, like), ilike(staff.phone, like))))
      .limit(4);
    for (const s of rows) {
      results.push({ id: s.id, group: "Staff", title: s.name, subtitle: s.designation ?? ROLE_LABELS[s.role], href: `/staff/${s.id}` });
      if (can("patients.view")) {
        results.push({ id: `pts-of-${s.id}`, group: "Patients", title: `Patients assigned to ${s.name}`, href: `/patients?dentist=${s.id}` });
      }
    }
  }

  /* --- inventory and expenses --- */
  if (can("inventory.view")) {
    const rows = await db
      .select({ id: inventory.id, name: inventory.name, sku: inventory.sku, stock: inventory.currentStock, unit: inventory.unit })
      .from(inventory)
      .where(or(ilike(inventory.name, like), ilike(inventory.sku, like), ilike(inventory.category, like)))
      .limit(4);
    for (const i of rows) {
      results.push({ id: i.id, group: "Inventory", title: i.name, subtitle: `${formatQuantity(i.stock)} ${i.unit} in stock${i.sku ? ` · ${i.sku}` : ""}`, href: `/inventory/${i.id}` });
    }
  }
  if (can("expenses.view")) {
    const rows = await db
      .select({ id: expenses.id, description: expenses.description, amount: expenses.amount, date: expenses.expenseDate, category: expenses.category })
      .from(expenses)
      .where(and(isNull(expenses.deletedAt), or(ilike(expenses.description, like), ilike(expenses.paidTo, like), ilike(expenses.reference, like))))
      .orderBy(desc(expenses.expenseDate))
      .limit(4);
    for (const e of rows) {
      results.push({
        id: e.id,
        group: "Expenses",
        title: e.description,
        subtitle: `${expenseCategoryLabels[e.category]} · ${formatMoney(e.amount, ctx.currency)}`,
        meta: formatDate(e.date),
        href: `/expenses?q=${encodeURIComponent(q)}`,
      });
    }
  }

  // De-duplicate entries that matched more than one way.
  const seen = new Set<string>();
  const unique = results.filter((r) => {
    const key = `${r.group}:${r.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { query: q, directHref, results: unique };
}

