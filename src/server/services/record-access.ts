import { sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { UserError } from "@/lib/action-result";
import type { DbOrTx } from "@/lib/db";
import { appointments, labOrders, patients, prescriptions, treatmentRecords, visits } from "@/lib/db/schema";
import type { Permission } from "@/lib/permissions";
import type { Actor } from "./audit";

/**
 * Whose clinical records (medical history, visits, chart, plans, prescriptions and documents) a person may open.
 * A dentist treats the patients who are assigned to them, booked with them or were seen by them, and opens
 * their records only; "records.all" opens everyone's. Booking a patient or taking them over is in the audit log,
 * so covering for a colleague is always possible and never unnoticed.
 */
export type RecordReader = { id: string; permissions: readonly Permission[] };
export type RecordActor = Actor & RecordReader;

const seesAll = (reader: RecordReader) => reader.permissions.includes("records.all");

/** The ids of a dentist's patients, one row for every reason. */
export const patientsOf = (dentistId: string | SQL): SQL => sql`(
  select p.id as patient_id from ${patients} p where p.assigned_dentist_id = ${dentistId}
  union all select a.patient_id from ${appointments} a where a.dentist_id = ${dentistId} and a.status <> 'cancelled'
  union all select v.patient_id from ${visits} v where v.dentist_id = ${dentistId}
  union all select t.patient_id from ${treatmentRecords} t where t.dentist_id = ${dentistId}
  union all select r.patient_id from ${prescriptions} r where r.dentist_id = ${dentistId}
  union all select l.patient_id from ${labOrders} l where l.dentist_id = ${dentistId} and l.cancelled_at is null)`;

/** For lists: the record belongs to a patient the reader may open. Undefined when that is everyone. */
export function isOpenTo(reader: RecordReader, patientId: AnyPgColumn | SQL): SQL | undefined {
  return seesAll(reader) ? undefined : sql`${patientId} in (select own.patient_id from ${patientsOf(reader.id)} own)`;
}

export async function mayOpenRecord(conn: DbOrTx, reader: RecordReader, patientId: string): Promise<boolean> {
  if (seesAll(reader)) return true;
  const { rows } = await conn.execute<{ open: boolean }>(sql`select exists (select 1 from ${patientsOf(reader.id)} own where own.patient_id = ${patientId}) as open`);
  return rows[0].open;
}

/** What someone is told who tries. */
export const RECORD_CLOSED = "Only a dentist who treats this patient can open or change their clinical record.";

/** For changes to a clinical record. */
export async function requireOpenRecord(conn: DbOrTx, reader: RecordReader, patientId: string): Promise<void> {
  if (!(await mayOpenRecord(conn, reader, patientId))) throw new UserError(RECORD_CLOSED);
}
