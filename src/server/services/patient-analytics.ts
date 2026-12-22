import { and, between, desc, eq, gt, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/lib/db";
import { patients, registrationSource, visits } from "@/lib/db/schema";
import { addMonths, type DateRange, type DateString } from "@/lib/dates";
import { splitRange, type Granularity, type Period } from "@/lib/reports";
import { periodKey } from "./finance-analytics";
import { inactivePatient } from "./patients";

/**
 * Patient figures for the dashboard and the reports. A patient is "seen" on a visit; "returning" means
 * seen in the period and also on an earlier day. Archived and merged records are not counted as registered.
 */

const countSql = sql<number>`count(*)::int`;
const registered = isNull(patients.deletedAt);

const firstVisits = db
  .select({ patientId: visits.patientId, firstVisit: sql<string>`min(${visits.visitDate})`.as("first_visit") })
  .from(visits)
  .groupBy(visits.patientId)
  .as("first_visits");

export async function patientSummary({ from, to }: DateRange) {
  const [[totals], [seen]] = await Promise.all([
    db
      .select({ registered: countSql, added: sql<number>`(count(*) filter (where ${patients.registrationDate} >= ${from}))::int` })
      .from(patients)
      .where(and(registered, lte(patients.registrationDate, to))),
    db
      .select({
        seen: sql<number>`count(distinct ${visits.patientId})::int`,
        returning: sql<number>`(count(distinct ${visits.patientId}) filter (where ${firstVisits.firstVisit} < ${from}))::int`,
      })
      .from(visits)
      .innerJoin(firstVisits, eq(firstVisits.patientId, visits.patientId))
      .where(between(visits.visitDate, from, to)),
  ]);
  return { ...totals, ...seen };
}

export type PatientSummary = Awaited<ReturnType<typeof patientSummary>>;

/** Registered patients who are inactive now: the same rule, and so the same number, as the patient list's filter. */
export async function countInactivePatients(since: DateString): Promise<number> {
  const [row] = await db.select({ count: countSql }).from(patients).where(and(registered, inactivePatient(since)));
  return row.count;
}

/** Of the patients seen in the `months` before the last `months` up to `on`, how many came back in those last months. */
export async function patientRetention(on: DateString, months: number) {
  const middle = addMonths(on, -months);
  const start = addMonths(middle, -months);
  const seenBetween = (after: DateString, until: DateString) =>
    db.selectDistinct({ patientId: visits.patientId }).from(visits).where(and(gt(visits.visitDate, after), lte(visits.visitDate, until)));
  const earlier = seenBetween(start, middle).as("earlier");
  const later = seenBetween(middle, on).as("later");
  const [row] = await db
    .select({ seenBefore: countSql, cameBack: sql<number>`count(${later.patientId})::int` })
    .from(earlier)
    .leftJoin(later, eq(later.patientId, earlier.patientId));
  return row;
}

export type PatientPeriod = Period & { added: number; seen: number; returning: number };

export async function patientsByPeriod(range: DateRange, granularity: Granularity): Promise<PatientPeriod[]> {
  const [added, seen] = await Promise.all([
    db
      .select({ period: periodKey(granularity, sql`${patients.registrationDate}`), count: countSql })
      .from(patients)
      .where(and(registered, between(patients.registrationDate, range.from, range.to)))
      .groupBy(sql`"period"`),
    db
      .select({
        period: periodKey(granularity, sql`${visits.visitDate}`),
        seen: sql<number>`count(distinct ${visits.patientId})::int`,
        returning: sql<number>`(count(distinct ${visits.patientId}) filter (where ${firstVisits.firstVisit} < greatest(date_trunc(${granularity}, ${visits.visitDate}::timestamp)::date, ${range.from}::date)))::int`,
      })
      .from(visits)
      .innerJoin(firstVisits, eq(firstVisits.patientId, visits.patientId))
      .where(between(visits.visitDate, range.from, range.to))
      .groupBy(sql`"period"`),
  ]);
  const addedBy = new Map(added.map((r) => [r.period, r.count]));
  const seenBy = new Map(seen.map((r) => [r.period, r]));
  return splitRange(range, granularity).map((p) => ({ ...p, added: addedBy.get(p.key) ?? 0, seen: seenBy.get(p.key)?.seen ?? 0, returning: seenBy.get(p.key)?.returning ?? 0 }));
}

const registeredIn = ({ from, to }: DateRange) => and(registered, between(patients.registrationDate, from, to));

/** How newly registered patients found the clinic. */
export async function registrationsBySource(range: DateRange): Promise<{ source: (typeof registrationSource.enumValues)[number]; patients: number }[]> {
  return db
    .select({ source: patients.registrationSource, patients: countSql })
    .from(patients)
    .where(registeredIn(range))
    .groupBy(patients.registrationSource)
    .orderBy(desc(countSql), patients.registrationSource);
}

/** Who referred newly registered patients: other patients, or a name noted at registration. */
export async function topReferrers(range: DateRange, limit: number) {
  const referrer = alias(patients, "referrer");
  const name = sql<string>`coalesce(${referrer.fullName}, ${patients.referredByName})`;
  return db
    .select({ patientId: referrer.id, name: name.as("name"), patientCode: referrer.patientCode, referred: countSql })
    .from(patients)
    .leftJoin(referrer, eq(referrer.id, patients.referredByPatientId))
    .where(and(registeredIn(range), or(isNotNull(patients.referredByPatientId), isNotNull(patients.referredByName))))
    .groupBy(referrer.id, name)
    .orderBy(desc(countSql), name)
    .limit(limit);
}
