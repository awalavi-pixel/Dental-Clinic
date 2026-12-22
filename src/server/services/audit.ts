import { and, count, desc, eq, gte, ilike, inArray, like, lt, notInArray, notLike, or, sql, type SQL } from "drizzle-orm";
import { auditLogs, staff, suppliers, treatments } from "@/lib/db/schema";
import { db, type DbOrTx } from "@/lib/db";
import { closedEntities, entitiesOf, RECORD_ENTITIES, type AuditArea, type AuditEntity, type AuditKind } from "@/lib/audit";
import { rangeToUtc, type DateString } from "@/lib/dates";
import { isOpenTo, type RecordReader } from "./record-access";

export type Actor = { id: string; name: string; ip?: string | null };

export type AuditEntry = {
  action: string;
  entityType: AuditEntity;
  entityId?: string | null;
  patientId?: string | null;
  summary: string;
  changes?: unknown;
};

export async function audit(conn: DbOrTx, actor: Actor | null, ...entries: AuditEntry[]): Promise<void> {
  await conn.insert(auditLogs).values(
    entries.map((entry) => ({
      staffId: actor?.id ?? null,
      staffName: actor?.name ?? "System",
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      patientId: entry.patientId ?? null,
      summary: entry.summary,
      changes: entry.changes ?? null,
      ipAddress: actor?.ip ?? null,
    })),
  );
}

/** Field-level before/after for the fields that actually changed. */
export function diff<T extends Record<string, unknown>>(before: T, after: Partial<T>): Record<string, { from: unknown; to: unknown }> {
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const key of Object.keys(after)) {
    const a = before[key];
    const b = after[key];
    if (JSON.stringify(a ?? null) !== JSON.stringify(b ?? null)) changes[key] = { from: a ?? null, to: b ?? null };
  }
  return changes;
}

/**
 * Records that a staff member opened a patient's file (access log for health data), at most once
 * per staff member and patient every 30 minutes so that browsing between tabs is not logged repeatedly.
 */
export async function auditPatientView(actor: Actor, patientId: string, label: string): Promise<void> {
  await db.execute(sql`
    insert into ${auditLogs} (staff_id, staff_name, action, entity_type, entity_id, patient_id, summary, ip_address)
    select ${actor.id}, ${actor.name}, 'patient.view', 'patient', ${patientId}, ${patientId}::uuid, ${`Opened the file of ${label}`}, ${actor.ip ?? null}
    where not exists (
      select 1 from ${auditLogs}
      where staff_id = ${actor.id} and patient_id = ${patientId}::uuid and action = 'patient.view' and at > now() - interval '30 minutes'
    )`);
}

/**
 * Records that a staff member opened a patient document (an X-ray, a report, a photo), at most once per
 * staff member and document every 30 minutes.
 */
export async function auditDocumentView(actor: Actor, document: { id: string; patientId: string }, label: string): Promise<void> {
  await db.execute(sql`
    insert into ${auditLogs} (staff_id, staff_name, action, entity_type, entity_id, patient_id, summary, ip_address)
    select ${actor.id}, ${actor.name}, 'document.view', 'document', ${document.id}, ${document.patientId}::uuid, ${`Opened ${label}`}, ${actor.ip ?? null}
    where not exists (
      select 1 from ${auditLogs}
      where entity_type = 'document' and entity_id = ${document.id} and staff_id = ${actor.id} and action = 'document.view' and at > now() - interval '30 minutes'
    )`);
}

/* ---------------------------------------------------------------- reading */

/** Records opened, printed or exported, as opposed to changed. */
const isAccess = or(like(auditLogs.action, "%.view"), like(auditLogs.action, "%.print"), like(auditLogs.action, "%.export"))!;
const isSignIn = like(auditLogs.action, "auth.%");
const isChange = and(
  notLike(auditLogs.action, "auth.%"),
  notLike(auditLogs.action, "%.view"),
  notLike(auditLogs.action, "%.print"),
  notLike(auditLogs.action, "%.export"),
)!;

/** Entries whose record the reader may open: what an entry says can reveal clinical or financial details. */
function readable(reader: RecordReader): SQL | undefined {
  const closed = closedEntities(reader.permissions);
  const isOwnPatient = isOpenTo(reader, auditLogs.patientId);
  return and(closed.length ? notInArray(auditLogs.entityType, closed) : undefined, isOwnPatient && or(notInArray(auditLogs.entityType, RECORD_ENTITIES), isOwnPatient));
}

const newestFirst = [desc(auditLogs.at), desc(auditLogs.id)];

const entryColumns = {
  id: auditLogs.id,
  at: auditLogs.at,
  staffName: auditLogs.staffName,
  action: auditLogs.action,
  entityType: auditLogs.entityType,
  entityId: auditLogs.entityId,
  patientId: auditLogs.patientId,
  summary: auditLogs.summary,
};

/** A patient's history (what staff did on the file), newest first, as far as the reader may read it. Who opened and printed the file is shown to people who may see the audit log. */
export async function listPatientTimeline(patientId: string, reader: RecordReader, limit: number) {
  return db
    .select(entryColumns)
    .from(auditLogs)
    .where(and(eq(auditLogs.patientId, patientId), readable(reader), reader.permissions.includes("audit.view") ? undefined : isChange))
    .orderBy(...newestFirst)
    .limit(limit);
}

/** The latest changes made anywhere in the clinic that the reader may see. */
export async function listRecentActivity(reader: RecordReader, limit: number) {
  return db.select(entryColumns).from(auditLogs).where(and(isChange, readable(reader))).orderBy(...newestFirst).limit(limit);
}

/** What one staff member did last, sign-ins and opened files included. */
export async function listStaffActivity(staffId: string, reader: RecordReader, limit: number) {
  return db.select(entryColumns).from(auditLogs).where(and(eq(auditLogs.staffId, staffId), readable(reader))).orderBy(...newestFirst).limit(limit);
}

export type AuditFilters = {
  q?: string;
  staffId?: string;
  patientId?: string;
  area?: AuditArea;
  kind?: AuditKind;
  from?: DateString;
  to?: DateString;
};

function auditConditions(filters: AuditFilters, reader: RecordReader, timeZone: string): SQL | undefined {
  const kinds: Record<AuditKind, SQL> = { changes: isChange, access: isAccess, signin: isSignIn };
  return and(
    // Text is searched only where it may be read: matching entries would otherwise reveal what they say.
    filters.q ? and(ilike(auditLogs.summary, `%${filters.q.replace(/[\\%_]/g, "\\$&")}%`), readable(reader)) : undefined,
    filters.staffId ? eq(auditLogs.staffId, filters.staffId) : undefined,
    filters.patientId ? eq(auditLogs.patientId, filters.patientId) : undefined,
    filters.area ? inArray(auditLogs.entityType, entitiesOf(filters.area)) : undefined,
    filters.kind ? kinds[filters.kind] : undefined,
    filters.from ? gte(auditLogs.at, rangeToUtc(filters.from, filters.from, timeZone).start) : undefined,
    filters.to ? lt(auditLogs.at, rangeToUtc(filters.to, filters.to, timeZone).end) : undefined,
  );
}

/**
 * A page of the audit log, newest first. Entries about records the reader has no access to are listed
 * without their text (`summary` is null): that something happened, when and by whom is no secret here.
 */
export async function listAuditLog(filters: AuditFilters, reader: RecordReader, timeZone: string, page: { limit: number; offset: number }) {
  const where = auditConditions(filters, reader, timeZone);
  const isReadable = readable(reader) ?? sql`true`;
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        ...entryColumns,
        summary: sql<string | null>`case when ${isReadable} then ${auditLogs.summary} end`,
        changes: sql<unknown>`case when ${isReadable} then ${auditLogs.changes} end`,
        ipAddress: auditLogs.ipAddress,
      })
      .from(auditLogs)
      .where(where)
      .orderBy(...newestFirst)
      .limit(page.limit)
      .offset(page.offset),
    db.select({ total: count() }).from(auditLogs).where(where),
  ]);
  return { rows, total };
}

/** Everyone who ever had a staff record, for filtering the log by person. */
export async function listAuditStaff() {
  return db.select({ id: staff.id, fullName: staff.fullName }).from(staff).orderBy(staff.fullName);
}

/** Names behind the ids stored in an entry's details: staff, treatments and suppliers. */
export async function auditNames(): Promise<Map<string, string>> {
  const [people, catalogue, companies] = await Promise.all([
    db.select({ id: staff.id, name: staff.fullName }).from(staff),
    db.select({ id: treatments.id, name: treatments.name }).from(treatments),
    db.select({ id: suppliers.id, name: suppliers.name }).from(suppliers),
  ]);
  return new Map([...people, ...catalogue, ...companies].map((r) => [r.id, r.name]));
}
