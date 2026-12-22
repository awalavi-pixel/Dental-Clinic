import { and, between, desc, eq, gte, lt, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { appointments, staff, treatmentRecords, treatments, visits } from "@/lib/db/schema";
import { rangeToUtc, type DateRange } from "@/lib/dates";
import { splitRange, type Granularity, type Period } from "@/lib/reports";
import { periodKey, type TreatmentCategory } from "./finance-analytics";

/** Appointments, treatments and dentists' activity, for the dashboard, the reports and the daily closing. */

const countSql = sql<number>`count(*)::int`;
const countWhere = (condition: SQL) => sql<number>`(count(*) filter (where ${condition}))::int`;

const statusCounts = {
  booked: countSql,
  completed: countWhere(sql`${appointments.status} = 'completed'`),
  cancelled: countWhere(sql`${appointments.status} = 'cancelled'`),
  noShow: countWhere(sql`${appointments.status} = 'no_show'`),
  /** Arrived or in treatment: in the clinic at the moment. */
  inClinic: countWhere(sql`${appointments.status} in ('arrived', 'in_treatment')`),
  /** Scheduled or confirmed: still expected. */
  expected: countWhere(sql`${appointments.status} in ('scheduled', 'confirmed')`),
};

export type AppointmentCounts = { booked: number; completed: number; cancelled: number; noShow: number; inClinic: number; expected: number };

const NO_APPOINTMENTS: AppointmentCounts = { booked: 0, completed: 0, cancelled: 0, noShow: 0, inClinic: 0, expected: 0 };

function startsIn({ from, to }: DateRange, timeZone: string) {
  const { start, end } = rangeToUtc(from, to, timeZone);
  return and(gte(appointments.startsAt, start), lt(appointments.startsAt, end));
}

export async function appointmentSummary(range: DateRange, timeZone: string): Promise<AppointmentCounts> {
  const [row] = await db.select(statusCounts).from(appointments).where(startsIn(range, timeZone));
  return row;
}

export type AppointmentPeriod = Period & AppointmentCounts;

export async function appointmentsByPeriod(range: DateRange, granularity: Granularity, timeZone: string): Promise<AppointmentPeriod[]> {
  const rows = await db
    .select({ period: periodKey(granularity, sql`${appointments.startsAt} at time zone ${timeZone}`), ...statusCounts })
    .from(appointments)
    .where(startsIn(range, timeZone))
    .groupBy(sql`"period"`);
  const byKey = new Map(rows.map((r) => [r.period, r]));
  return splitRange(range, granularity).map((p) => ({ ...NO_APPOINTMENTS, ...byKey.get(p.key), ...p }));
}

/** Appointments per weekday (0 = Sunday … 6 = Saturday). */
export async function appointmentsByWeekday(range: DateRange, timeZone: string): Promise<Map<number, AppointmentCounts>> {
  const rows = await db
    .select({ weekday: sql<number>`extract(dow from ${appointments.startsAt} at time zone ${timeZone})::int`.as("weekday"), ...statusCounts })
    .from(appointments)
    .where(startsIn(range, timeZone))
    .groupBy(sql`"weekday"`);
  return new Map(rows.map(({ weekday, ...counts }) => [weekday, counts]));
}

const performedIn = ({ from, to }: DateRange) => between(treatmentRecords.performedOn, from, to);

/** Treatments performed, most frequent first, with how many were completed that day. Treatments outside the catalogue have no id and count as "other". */
export async function treatmentsPerformed(range: DateRange) {
  const name = sql<string>`coalesce(${treatments.name}, ${treatmentRecords.treatmentName})`;
  const category = sql<TreatmentCategory>`coalesce(${treatments.category}, 'other')`;
  return db
    .select({
      treatmentId: sql<string | null>`min(${treatments.id}::text)`,
      name: name.as("name"),
      category: category.as("category"),
      count: countSql,
      completed: countWhere(sql`${treatmentRecords.status} = 'completed'`),
      patients: sql<number>`count(distinct ${treatmentRecords.patientId})::int`,
    })
    .from(treatmentRecords)
    .leftJoin(treatments, eq(treatments.id, treatmentRecords.treatmentId))
    .where(performedIn(range))
    .groupBy(name, category)
    .orderBy(desc(countSql), name);
}

/** How many treatments were performed and what they were charged at, before discounts. */
export async function treatmentValue(range: DateRange) {
  const [row] = await db
    .select({ treatments: countSql, charged: sql<string>`coalesce(sum(${treatmentRecords.cost}), 0)`, average: sql<string>`round(coalesce(avg(${treatmentRecords.cost}), 0), 2)` })
    .from(treatmentRecords)
    .where(performedIn(range));
  return row;
}

export async function treatmentsByPeriod(range: DateRange, granularity: Granularity): Promise<(Period & { count: number })[]> {
  const rows = await db
    .select({ period: periodKey(granularity, sql`${treatmentRecords.performedOn}`), count: countSql })
    .from(treatmentRecords)
    .where(performedIn(range))
    .groupBy(sql`"period"`);
  const byKey = new Map(rows.map((r) => [r.period, r.count]));
  return splitRange(range, granularity).map((p) => ({ ...p, count: byKey.get(p.key) ?? 0 }));
}

export async function countTreatments(): Promise<number> {
  const [row] = await db.select({ count: countSql }).from(treatmentRecords);
  return row.count;
}

/** Each dentist's appointments, patients seen and treatments. Dentists with nothing in the period are left out. */
export async function dentistActivity(range: DateRange, timeZone: string) {
  const [booked, seen, performed] = await Promise.all([
    db.select({ dentistId: appointments.dentistId, ...statusCounts }).from(appointments).where(startsIn(range, timeZone)).groupBy(appointments.dentistId),
    db
      .select({ dentistId: visits.dentistId, patients: sql<number>`count(distinct ${visits.patientId})::int` })
      .from(visits)
      .where(between(visits.visitDate, range.from, range.to))
      .groupBy(visits.dentistId),
    db.select({ dentistId: treatmentRecords.dentistId, treatments: countSql }).from(treatmentRecords).where(performedIn(range)).groupBy(treatmentRecords.dentistId),
  ]);
  const bookedBy = new Map(booked.map((r) => [r.dentistId, r]));
  const seenBy = new Map(seen.map((r) => [r.dentistId, r.patients]));
  const performedBy = new Map(performed.map((r) => [r.dentistId, r.treatments]));
  const people = await db.select({ dentistId: staff.id, name: staff.fullName }).from(staff).orderBy(staff.fullName);
  return people
    .filter((p) => bookedBy.has(p.dentistId) || seenBy.has(p.dentistId) || performedBy.has(p.dentistId))
    .map((p) => ({ ...NO_APPOINTMENTS, ...bookedBy.get(p.dentistId), ...p, patients: seenBy.get(p.dentistId) ?? 0, treatments: performedBy.get(p.dentistId) ?? 0 }));
}
