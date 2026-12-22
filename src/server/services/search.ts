import { and, asc, count, desc, eq, gte, ilike, inArray, isNull, lt, max, ne, or, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { db } from "@/lib/db";
import {
  appointments,
  doctors,
  expenses,
  inventory,
  invoiceItems,
  invoices,
  patients,
  payments,
  prescriptionItems,
  prescriptions,
  staff,
  treatmentRecords,
  treatments,
  visits,
} from "@/lib/db/schema";
import { OPEN_STATUSES } from "@/lib/appointments";
import { formatDate, formatDateTime, rangeToUtc, toZoned, type DateRange } from "@/lib/dates";
import { expenseCategoryLabels } from "@/lib/labels";
import { formatStock } from "@/lib/inventory";
import { formatMoney, money } from "@/lib/money";
import { ROLE_LABELS, type Permission } from "@/lib/permissions";
import { escapeLike, parseAge, parseDay, parseMonth } from "@/lib/search-query";
import { SEARCH_GROUPS, type SearchResult } from "@/lib/search-types";
import { pluralize } from "@/lib/utils";
import { hasNumber, hasWords, identifiesPatient, soundsLike } from "./matching";
import { isOpenTo, patientsOf, type RecordReader } from "./record-access";

/** Who searches and when. Text is only matched against records this person may read, so a search never tells more than the pages do. */
export type PatientSearchContext = RecordReader & { today: string; timeZone: string };

/** Active records, plus an archived or merged one when its exact patient ID is searched (old paper cards). */
export function activeOrExactCode(q: string | undefined): SQL {
  return q ? or(isNull(patients.deletedAt), sql`lower(${patients.patientCode}) = lower(${q.trim()})`)! : isNull(patients.deletedAt);
}

/** The month ("December 2026") or day ("20/12/2026") a search text names. */
function periodOf(q: string): (DateRange & { label: string }) | null {
  const day = parseDay(q);
  return parseMonth(q) ?? (day ? { from: day, to: day, label: formatDate(day) } : null);
}

/**
 * Finds patients by what identifies them, an age ("age 35"), a date or month (registered, seen or booked
 * then), the treatments they had, what they were charged for, invoice and receipt numbers, payment
 * references and their dentist's name.
 *
 * Every way to match is a list of patient ids of its own, so that each can use its own index and the
 * search stays fast with years of records.
 */
export function patientTextCondition(q: string, ctx: PatientSearchContext): SQL {
  const may = (permission: Permission) => ctx.permissions.includes(permission);
  const like = `%${escapeLike(q)}%`;
  const nobodyIdentified = sql`not exists (select 1 from ${patients} n where n.deleted_at is null and ${identifiesPatient(q, sql`n.search_text`)})`;
  const nobodyNamed = sql`not exists (select 1 from ${patients} n where n.deleted_at is null and ${hasWords(sql`n.full_name`, q)})`;
  const found: SQL[] = [
    sql`select x.id from ${patients} x where ${identifiesPatient(q, sql`x.search_text`)}`,
    // The same name in another spelling, when nobody has it as typed.
    sql`select x.id from ${patients} x where ${soundsLike(sql`x.full_name`, q)} and ${nobodyIdentified}`,
    // A dentist's patients, unless patients have the name themselves: "Abdullah" means Abdullah Khan, not everyone Dr. Abdullah treats.
    sql`select own.patient_id from ${staff} s cross join lateral ${patientsOf(sql`s.id`)} own where ${hasWords(sql`s.full_name`, q)} and ${nobodyNamed}`,
  ];
  const age = parseAge(q);
  if (age !== null) found.push(sql`select x.id from ${patients} x where date_part('year', age(${ctx.today}::date, x.date_of_birth)) = ${age}`);
  const period = periodOf(q);
  if (period) {
    found.push(
      sql`select x.id from ${patients} x where x.registration_date between ${period.from} and ${period.to}`,
      sql`select v.patient_id from ${visits} v where v.visit_date between ${period.from} and ${period.to}`,
    );
    if (may("appointments.view")) {
      const { start, end } = rangeToUtc(period.from, period.to, ctx.timeZone);
      found.push(sql`select a.patient_id from ${appointments} a where a.starts_at >= ${start} and a.starts_at < ${end}`);
    }
  }
  if (may("medical.view")) found.push(sql`select t.patient_id from ${treatmentRecords} t where ${and(hasWords(sql`t.treatment_name`, q), isOpenTo(ctx, sql`t.patient_id`))}`);
  if (may("billing.view")) {
    found.push(
      sql`select i.patient_id from ${invoices} i where i.invoice_number ilike ${like}`,
      sql`select i.patient_id from ${invoiceItems} it join ${invoices} i on i.id = it.invoice_id where i.status <> 'void' and ${hasWords(sql`it.description`, q)}`,
      sql`select p.patient_id from ${payments} p where p.receipt_number ilike ${like} or p.reference ilike ${like}`,
    );
  }
  return sql`${patients.id} in (${sql.join(found, sql` union all `)})`;
}

/** The order for patients found by a text: the exact patient ID, then the text as typed, then the closest names. */
export function bestMatchFirst(q: string): SQL[] {
  return [
    sql`(lower(${patients.patientCode}) = lower(${q})) desc`,
    sql`(${patients.searchText} like ${`%${escapeLike(q.toLowerCase())}%`}) desc`,
    sql`word_similarity(${q}, ${patients.fullName}) desc`,
    asc(patients.fullName),
  ];
}

/* ------------------------------------------------------ the header search */

type Reader = PatientSearchContext & { currency: string };
/** A result, with the record's own number when it has one: typing the whole number opens the record. */
type Found = SearchResult & { number?: string };
type Search = { q: string; like: string; reader: Reader; people: { id: string; name: string }[] };

const MAX_RELATED_PATIENTS = 3;

async function findPatients({ q, reader }: Search) {
  return db
    .select({ id: patients.id, code: patients.patientCode, name: patients.fullName, phone: patients.phone })
    .from(patients)
    .where(and(activeOrExactCode(q), patientTextCondition(q, reader)))
    .orderBy(...bestMatchFirst(q))
    .limit(8);
}

const nameOf = (search: Search, id: string) => search.people.find((p) => p.id === id)!.name;
/** The record belongs to one of the patients the search is about. */
const ofPeople = (patientId: AnyPgColumn, search: Search) => inArray(patientId, search.people.map((p) => p.id));

/** A date or month is a shortcut into the lists of that period. */
async function findPeriod({ q, reader }: Search, can: (p: Permission) => boolean): Promise<Found[]> {
  const period = periodOf(q);
  if (!period) return [];
  const { from, to, label } = period;
  const { start, end } = rangeToUtc(from, to, reader.timeZone);
  const [booked, registered] = await Promise.all([
    can("appointments.view") ? db.$count(appointments, and(gte(appointments.startsAt, start), lt(appointments.startsAt, end))) : null,
    can("patients.view") ? db.$count(patients, and(isNull(patients.deletedAt), sql`${patients.registrationDate} between ${from} and ${to}`)) : null,
  ]);
  const results: Found[] = [];
  if (registered !== null) results.push({ id: "period", group: "Patients", title: `Registered · ${label}`, subtitle: pluralize(registered, "new patient"), href: `/patients?regFrom=${from}&regTo=${to}` });
  if (booked !== null) results.push({ id: "period", group: "Appointments", title: `Appointments · ${label}`, subtitle: pluralize(booked, "appointment"), href: `/appointments?from=${from}&to=${to}` });
  if (can("medical.view")) results.push({ id: "period", group: "Treatments", title: `Treatments · ${label}`, subtitle: "Performed in this period", href: `/treatments?from=${from}&to=${to}` });
  if (can("billing.view")) results.push({ id: "period", group: "Invoices", title: `Invoices · ${label}`, subtitle: "Issued in this period", href: `/billing?from=${from}&to=${to}` });
  return results;
}

async function findUpcoming(search: Search): Promise<Found[]> {
  if (!search.people.length) return [];
  const { today, timeZone } = search.reader;
  const rows = await db
    .select({ id: appointments.id, patientId: appointments.patientId, startsAt: appointments.startsAt })
    .from(appointments)
    .where(and(ofPeople(appointments.patientId, search), gte(appointments.startsAt, rangeToUtc(today, today, timeZone).start), inArray(appointments.status, OPEN_STATUSES)))
    .orderBy(appointments.startsAt)
    .limit(5);
  return rows.map((a) => ({ id: a.id, group: "Appointments", title: `${nameOf(search, a.patientId)} · upcoming`, subtitle: formatDateTime(a.startsAt, timeZone), href: `/appointments/${a.id}` }));
}

async function findVisits(search: Search, can: (p: Permission) => boolean): Promise<Found[]> {
  if (!search.people.length) return [];
  const tab = can("medical.view") ? "?tab=visits" : can("appointments.view") ? "?tab=appointments" : "";
  const rows = await db
    .select({ patientId: visits.patientId, count: count(), last: max(visits.visitDate) })
    .from(visits)
    .where(ofPeople(visits.patientId, search))
    .groupBy(visits.patientId);
  return rows.map((v) => ({ id: v.patientId, group: "Visits", title: `${nameOf(search, v.patientId)} · ${pluralize(v.count, "visit")}`, meta: `Last ${formatDate(v.last)}`, href: `/patients/${v.patientId}${tab}` }));
}

/** What a treatment costs, for someone who asks at the desk or on the phone. */
async function findPrices({ q, reader }: Search): Promise<Found[]> {
  const rows = await db
    .select({ id: treatments.id, name: treatments.name, price: treatments.standardPrice })
    .from(treatments)
    .where(and(eq(treatments.isActive, true), hasWords(treatments.name, q)))
    .orderBy(asc(treatments.sortOrder), asc(treatments.name))
    .limit(3);
  return rows.map((t) => ({ id: t.id, group: "Price list", title: t.name, subtitle: t.price === null ? "No standard price set" : formatMoney(t.price, reader.currency), href: "/treatments/catalogue" }));
}

async function findTreatments(search: Search): Promise<Found[]> {
  const rows = await db
    .select({ id: treatmentRecords.id, patientId: treatmentRecords.patientId, name: treatmentRecords.treatmentName, on: treatmentRecords.performedOn, patient: patients.fullName, code: patients.patientCode })
    .from(treatmentRecords)
    .innerJoin(patients, eq(patients.id, treatmentRecords.patientId))
    .where(and(isNull(patients.deletedAt), isOpenTo(search.reader, treatmentRecords.patientId), or(hasWords(treatmentRecords.treatmentName, search.q), ofPeople(treatmentRecords.patientId, search))))
    .orderBy(desc(treatmentRecords.performedOn))
    .limit(6);
  return rows.map((t) => ({ id: t.id, group: "Treatments", title: t.name, subtitle: `${t.patient} · ${t.code}`, meta: formatDate(t.on), href: `/patients/${t.patientId}?tab=visits` }));
}

async function findInvoices(search: Search): Promise<Found[]> {
  const rows = await db
    .select({ id: invoices.id, number: invoices.invoiceNumber, status: invoices.status, balance: invoices.balance, total: invoices.total, patient: patients.fullName })
    .from(invoices)
    .innerJoin(patients, eq(patients.id, invoices.patientId))
    .where(or(ilike(invoices.invoiceNumber, search.like), and(ofPeople(invoices.patientId, search), ne(invoices.status, "void"), sql`${invoices.balance} > 0`)))
    .orderBy(desc(invoices.issueDate))
    .limit(5);
  const amount = (value: string) => formatMoney(value, search.reader.currency);
  return rows.map((i) => ({
    id: i.id,
    number: i.number,
    group: "Invoices",
    title: `${i.number} · ${i.patient}`,
    subtitle: i.status === "void" ? "Void" : money(i.balance).greaterThan(0) ? `Outstanding ${amount(i.balance)}` : `Paid · ${amount(i.total)}`,
    href: `/billing/invoices/${i.id}`,
  }));
}

async function findPayments(search: Search): Promise<Found[]> {
  const rows = await db
    .select({ id: payments.id, number: payments.receiptNumber, amount: payments.amount, status: payments.status, paidAt: payments.paidAt, invoiceId: payments.invoiceId, reference: payments.reference, patient: patients.fullName })
    .from(payments)
    .innerJoin(patients, eq(patients.id, payments.patientId))
    .where(or(ilike(payments.receiptNumber, search.like), ilike(payments.reference, search.like), ofPeople(payments.patientId, search)))
    .orderBy(desc(payments.paidAt))
    .limit(5);
  return rows.map((p) => ({
    id: p.id,
    number: p.number,
    group: "Payments",
    title: `${p.number} · ${formatMoney(p.amount, search.reader.currency)}`,
    subtitle: [p.patient, p.reference && `Ref ${p.reference}`, p.status === "void" && "Void"].filter(Boolean).join(" · "),
    meta: formatDate(toZoned(p.paidAt, search.reader.timeZone).date),
    href: `/billing/invoices/${p.invoiceId}`,
  }));
}

async function findPrescriptions(search: Search): Promise<Found[]> {
  const prescribed = db.select({ id: prescriptionItems.prescriptionId }).from(prescriptionItems).where(hasWords(prescriptionItems.medicine, search.q));
  const rows = await db
    .select({ id: prescriptions.id, number: prescriptions.rxNumber, on: prescriptions.issuedOn, cancelledAt: prescriptions.deletedAt, patient: patients.fullName })
    .from(prescriptions)
    .innerJoin(patients, eq(patients.id, prescriptions.patientId))
    .where(and(isOpenTo(search.reader, prescriptions.patientId), or(ilike(prescriptions.rxNumber, search.like), inArray(prescriptions.id, prescribed), ofPeople(prescriptions.patientId, search))))
    .orderBy(desc(prescriptions.issuedOn))
    .limit(5);
  return rows.map((r) => ({ id: r.id, number: r.number, group: "Prescriptions", title: `${r.number} · ${r.patient}`, subtitle: r.cancelledAt ? "Cancelled" : undefined, meta: formatDate(r.on), href: `/prescriptions/${r.id}` }));
}

async function findStaff({ q, like }: Search, can: (p: Permission) => boolean): Promise<Found[]> {
  const rows = await db
    .select({ id: staff.id, name: staff.fullName, designation: staff.designation, role: staff.role, isDentist: sql<boolean>`${doctors.staffId} is not null` })
    .from(staff)
    .leftJoin(doctors, eq(doctors.staffId, staff.id))
    .where(and(isNull(staff.deletedAt), or(hasWords(staff.fullName, q), ilike(staff.email, like), hasNumber(staff.phone, q))))
    .limit(4);
  return rows.flatMap((s): Found[] => [
    { id: s.id, group: "Staff", title: s.name, subtitle: s.designation ?? ROLE_LABELS[s.role], href: `/staff/${s.id}` },
    ...(can("patients.view") && s.isDentist ? [{ id: `of-${s.id}`, group: "Patients" as const, title: `Patients of ${s.name}`, href: `/patients?dentist=${s.id}` }] : []),
  ]);
}

async function findItems({ q, like }: Search): Promise<Found[]> {
  const rows = await db
    .select({ id: inventory.id, name: inventory.name, sku: inventory.sku, stock: inventory.currentStock, unit: inventory.unit, isActive: inventory.isActive })
    .from(inventory)
    .where(or(hasWords(inventory.name, q), ilike(inventory.sku, like), hasWords(inventory.category, q)))
    .orderBy(desc(inventory.isActive), asc(inventory.name))
    .limit(4);
  return rows.map((i) => ({ id: i.id, group: "Inventory", title: i.name, subtitle: [`${formatStock(i.stock, i.unit)} in stock`, i.sku, !i.isActive && "Inactive"].filter(Boolean).join(" · "), href: `/inventory/${i.id}` }));
}

async function findExpenses({ q, like, reader }: Search): Promise<Found[]> {
  const rows = await db
    .select({ id: expenses.id, description: expenses.description, amount: expenses.amount, date: expenses.expenseDate, category: expenses.category })
    .from(expenses)
    .where(and(isNull(expenses.deletedAt), or(hasWords(expenses.description, q), hasWords(expenses.paidTo, q), ilike(expenses.reference, like))))
    .orderBy(desc(expenses.expenseDate))
    .limit(4);
  return rows.map((e) => ({ id: e.id, group: "Expenses", title: e.description, subtitle: `${expenseCategoryLabels[e.category]} · ${formatMoney(e.amount, reader.currency)}`, meta: formatDate(e.date), href: `/expenses?q=${encodeURIComponent(q)}` }));
}

/** Searches every kind of record this person may read. The record whose whole number was typed comes first, then group by group. */
export async function searchEverything(text: string, reader: Reader): Promise<SearchResult[]> {
  const q = text.trim().replace(/\s+/g, " ").slice(0, 100);
  if (q.length < 2) return [];
  const can = (p: Permission) => reader.permissions.includes(p);
  const search: Search = { q, like: `%${escapeLike(q)}%`, reader, people: [] };

  const matches = can("patients.view") ? await findPatients(search) : [];
  const people: Found[] = matches.map((p) => ({ id: p.id, number: p.code, group: "Patients", title: p.name, subtitle: `${p.code} · ${p.phone}`, href: `/patients/${p.id}` }));
  // Their visits, invoices and so on are shown once the search is about someone in particular, not for "0300" or "Ahmed".
  if (matches.length <= MAX_RELATED_PATIENTS) search.people = matches;

  const groups = await Promise.all([
    findPeriod(search, can),
    people,
    can("medical.view") || can("billing.view") ? findPrices(search) : [],
    can("appointments.view") ? findUpcoming(search) : [],
    findVisits(search, can),
    can("medical.view") ? findTreatments(search) : [],
    can("billing.view") ? findInvoices(search) : [],
    can("billing.view") ? findPayments(search) : [],
    can("medical.view") ? findPrescriptions(search) : [],
    can("staff.view") ? findStaff(search, can) : [],
    can("inventory.view") ? findItems(search) : [],
    can("expenses.view") ? findExpenses(search) : [],
  ]);
  const place = (result: SearchResult) => (result.isExact ? -1 : SEARCH_GROUPS.indexOf(result.group));
  return groups
    .flat()
    .map(({ number, ...result }): SearchResult => (number?.toLowerCase() === q.toLowerCase() ? { ...result, isExact: true } : result))
    .sort((a, b) => place(a) - place(b));
}
