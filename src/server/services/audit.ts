import { and, desc, notLike, sql } from "drizzle-orm";
import { auditLogs } from "@/lib/db/schema";
import { db, type DbOrTx } from "@/lib/db";

export type Actor = { id: string; name: string; ip?: string | null };

export type AuditEntry = {
  action: string;
  entityType: string;
  entityId?: string | null;
  patientId?: string | null;
  summary: string;
  changes?: unknown;
};

export async function audit(conn: DbOrTx, actor: Actor | null, entry: AuditEntry): Promise<void> {
  await conn.insert(auditLogs).values({
    staffId: actor?.id ?? null,
    staffName: actor?.name ?? "System",
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId ?? null,
    patientId: entry.patientId ?? null,
    summary: entry.summary,
    changes: entry.changes ?? null,
    ipAddress: actor?.ip ?? null,
  });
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

/** A patient's activity history (everything staff did on the file), newest first. Opening and printing the file are an access log, shown only with `includeViews`. */
export async function listPatientTimeline(patientId: string, options: { includeViews: boolean; limit?: number }) {
  return db
    .select({ id: auditLogs.id, at: auditLogs.at, staffName: auditLogs.staffName, action: auditLogs.action, summary: auditLogs.summary })
    .from(auditLogs)
    .where(sql`${auditLogs.patientId} = ${patientId} ${options.includeViews ? sql`` : sql`and ${auditLogs.action} not in ('patient.view', 'patient.print', 'document.view')`}`)
    .orderBy(sql`${auditLogs.at} desc, ${auditLogs.id} desc`)
    .limit(options.limit ?? 200);
}

/** The latest changes made anywhere in the clinic, for the dashboard: sign-ins, file openings, prints and exports are left out. */
export async function listRecentActivity(limit: number) {
  return db
    .select({
      id: auditLogs.id,
      at: auditLogs.at,
      staffName: auditLogs.staffName,
      action: auditLogs.action,
      entityType: auditLogs.entityType,
      entityId: auditLogs.entityId,
      patientId: auditLogs.patientId,
      summary: auditLogs.summary,
    })
    .from(auditLogs)
    .where(and(notLike(auditLogs.action, "auth.%"), notLike(auditLogs.action, "%.view"), notLike(auditLogs.action, "%.print"), notLike(auditLogs.action, "%.export")))
    .orderBy(desc(auditLogs.at), desc(auditLogs.id))
    .limit(limit);
}
