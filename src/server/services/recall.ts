import { and, asc, desc, eq, isNotNull, isNull, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { appointments, communications, followUps, labOrders, patients, staff, treatmentPlanItems, treatmentPlans, visits } from "@/lib/db/schema";
import { addMonths, rangeToUtc, type DateString } from "@/lib/dates";
import { identifiesPatient } from "./matching";
import { lastSeenSql } from "./patients";
import { patientsOf } from "./record-access";
import type { ClinicSettings } from "./settings";

/**
 * Recall: the patients the clinic should call because nobody is expecting them, although agreed treatment
 * is not finished or they have not been in for a while (the months are a setting).
 */
export const RECALL_REASONS = ["treatment", "absent"] as const;
export type RecallReason = (typeof RECALL_REASONS)[number];
export const RECALL_CONTACTS = ["none", "made"] as const;
export type RecallContact = (typeof RECALL_CONTACTS)[number];
export const RECALL_PAGE_SIZE = 50;

export type RecallFilters = { why?: RecallReason; contact?: RecallContact; q?: string; dentistId?: string; page: number };
type RecallSettings = Pick<ClinicSettings, "timezone" | "inactivePatientMonths">;

/**
 * Who is not taken care of elsewhere: no visit today or booked, no open follow-up and no lab work on its
 * way. A patient marked inactive is left in peace.
 */
function nobodyExpects(today: DateString, timeZone: string): SQL {
  const { start } = rangeToUtc(today, today, timeZone);
  return and(
    isNull(patients.deletedAt),
    eq(patients.status, "active"),
    sql`${lastSeenSql} < ${today}`,
    sql`not exists (select 1 from ${appointments} a where a.patient_id = ${patients.id} and a.starts_at >= ${start} and a.status in ('scheduled', 'confirmed'))`,
    sql`not exists (select 1 from ${followUps} f where f.patient_id = ${patients.id} and f.status = 'pending')`,
    sql`not exists (select 1 from ${labOrders} l where l.patient_id = ${patients.id} and l.fitted_on is null and l.cancelled_at is null)`,
  )!;
}

/** The patient agreed to a treatment plan that still has something to do. */
const treatmentLeft = sql<boolean>`exists (
  select 1 from ${treatmentPlans} tp join ${treatmentPlanItems} i on i.plan_id = tp.id
  where tp.patient_id = ${patients.id} and tp.status in ('accepted', 'in_progress') and i.status in ('planned', 'in_progress'))`;

const absent = (settings: RecallSettings, today: DateString) => sql<boolean>`${lastSeenSql} < ${addMonths(today, -settings.inactivePatientMonths)}`;

const lastVisit = db
  .select({ visitDate: visits.visitDate, dentistId: visits.dentistId, dentistName: staff.fullName })
  .from(visits)
  .leftJoin(staff, eq(staff.id, visits.dentistId))
  .where(eq(visits.patientId, patients.id))
  .orderBy(desc(visits.visitDate), desc(visits.createdAt))
  .limit(1)
  .as("last_visit");

/** The last time the clinic called or wrote to bring the patient back; what was before their last visit has served its purpose. */
const lastContact = (timeZone: string) =>
  db
    .select({ at: communications.createdAt, channel: communications.channel, body: communications.body })
    .from(communications)
    .where(and(eq(communications.patientId, patients.id), eq(communications.purpose, "recall"), sql`(${communications.createdAt} at time zone ${timeZone})::date > ${lastSeenSql}`))
    .orderBy(desc(communications.createdAt))
    .limit(1)
    .as("last_contact");

/** The recall list: patients nobody has contacted yet first, those with treatment left on top; then the others, the longest wait first. */
export async function listRecall(filters: RecallFilters, settings: RecallSettings, today: DateString) {
  const contact = lastContact(settings.timezone);
  const reasons: Record<RecallReason, SQL<boolean>> = { treatment: treatmentLeft, absent: absent(settings, today) };
  const where = and(
    nobodyExpects(today, settings.timezone),
    filters.why ? reasons[filters.why] : or(reasons.treatment, reasons.absent),
    filters.contact && (filters.contact === "none" ? isNull(contact.at) : isNotNull(contact.at)),
    filters.q ? identifiesPatient(filters.q) : undefined,
    filters.dentistId ? sql`${patients.id} in (select own.patient_id from ${patientsOf(filters.dentistId)} own)` : undefined,
  );
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        id: patients.id,
        fullName: patients.fullName,
        patientCode: patients.patientCode,
        phone: patients.phone,
        whatsapp: patients.whatsapp,
        lastSeen: lastSeenSql,
        lastVisitOn: lastVisit.visitDate,
        lastDentist: lastVisit.dentistName,
        dentistId: sql<string | null>`coalesce(${lastVisit.dentistId}, ${patients.assignedDentistId})`,
        treatmentLeft: reasons.treatment,
        absent: reasons.absent,
        contactedAt: contact.at,
        contactChannel: contact.channel,
        contactNote: contact.body,
      })
      .from(patients)
      .leftJoinLateral(lastVisit, sql`true`)
      .leftJoinLateral(contact, sql`true`)
      .where(where)
      .orderBy(sql`${contact.at} asc nulls first`, desc(reasons.treatment), desc(lastSeenSql), asc(patients.id))
      .limit(RECALL_PAGE_SIZE)
      .offset((filters.page - 1) * RECALL_PAGE_SIZE),
    db.select({ total: sql<number>`count(*)::int` }).from(patients).leftJoinLateral(contact, sql`true`).where(where),
  ]);
  return { rows, total };
}

export type RecallRow = Awaited<ReturnType<typeof listRecall>>["rows"][number];

/** How many patients have agreed treatment left while nobody is expecting them. */
export async function countTreatmentLeft(today: DateString, timeZone: string): Promise<number> {
  const [row] = await db.select({ count: sql<number>`count(*)::int` }).from(patients).where(and(nobodyExpects(today, timeZone), treatmentLeft));
  return row.count;
}
