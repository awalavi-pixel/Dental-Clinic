import { sql } from "drizzle-orm";
import { z } from "zod";
import { db, type DbOrTx, type Transaction } from "@/lib/db";
import { visits } from "@/lib/db/schema";
import { UserError } from "@/lib/action-result";
import type { DateString } from "@/lib/dates";
import { formatNumber } from "@/lib/money";
import { cellProblem, describeCell, IMPORT_COLUMNS, MAX_IMPORT_ROWS, readHeadings, readRow, type ImportField } from "@/lib/patient-import";
import { pluralize } from "@/lib/utils";
import { listOf, requiredDate } from "@/lib/validation";
import { readSpreadsheet, type Sheet, type SheetRow } from "../imports/spreadsheet";
import { audit, type Actor } from "./audit";
import { insertPatients, medicalSchema, patientSchema, type NewPatient } from "./patients";
import { claimSubmission } from "./submissions";

/**
 * Registers the patients of a list the clinic already keeps. Every row goes by the rules of the registration
 * form. Rows with mistakes and people who are registered already are left out, so a list can be corrected and
 * imported again: whoever came in the first time is recognised.
 */

/** The headings may stand below a title. */
const HEADING_ROWS = 20;
/** Rows of each kind sent to the screen. */
const SHOWN = 100;
const ROWS_AT_ONCE = 500;

export const importSchema = (today: DateString) =>
  z.object({
    /** The registration date of patients whose row has no date at all. */
    registeredOn: requiredDate().refine((day) => day <= today, "Choose today or an earlier day"),
    /** Rows to import although the person seems to be registered already. */
    anyway: listOf(z.coerce.number().int()),
  });
export type ImportOptions = z.infer<ReturnType<typeof importSchema>>;

type List = { sheet: string; headings: string[]; fields: (ImportField | null)[]; rows: SheetRow[] };
type Accepted = NewPatient & { row: number; lastVisit?: DateString; /** Gets the registration date chosen for the import. */ undated: boolean };
type Refused = { row: number; name: string; problems: string[] };
/** Somebody who is registered already, or stands further up in the same list. */
type Known = { row: number; name: string; phone: string; same: { name: string; phone: string; patient: { id: string; code: string } | null; row: number | null } };

function findLists(sheets: Sheet[]): List[] {
  return sheets.flatMap(({ name, rows }) => {
    for (const [i, { cells }] of rows.slice(0, HEADING_ROWS).entries()) {
      const fields = readHeadings(cells);
      if (fields) return { sheet: name, headings: cells, fields, rows: rows.slice(i + 1) };
    }
    return [];
  });
}

function checkRow(fields: List["fields"], { number: row, cells }: SheetRow, registeredOn: DateString, today: DateString): Accepted | Refused {
  const { values, problems } = readRow(fields, cells);
  // Whoever was here is registered since that day at the latest.
  const registrationDate = values.registrationDate ?? (values.lastVisit && values.lastVisit < registeredOn ? values.lastVisit : registeredOn);
  const input = patientSchema.safeParse({ category: "regular", registrationSource: "other", ...values, registrationDate });
  const medical = medicalSchema.safeParse(values);
  const advice = new Map<ImportField, string>();
  for (const field of ["registrationDate", "lastVisit"] as const) {
    if (values[field] && values[field] > today) advice.set(field, "This day has not come yet.");
  }
  for (const { path, message } of [...(input.error?.issues ?? []), ...(medical.error?.issues ?? [])]) {
    const field = path[0] as ImportField;
    // A cell that is empty or could not be read is noted already.
    if (values[field] && !advice.has(field)) advice.set(field, `${message}.`);
  }
  for (const [field, message] of advice) problems.push(cellProblem(field, describeCell(field, cells[fields.indexOf(field)])!, message));
  if (problems.length || !input.success || !medical.success) return { row, name: values.fullName ?? "", problems };
  // The age in a list is from the day the patient was entered there.
  return { row, undated: !values.registrationDate && registrationDate === registeredOn, lastVisit: values.lastVisit, input: input.data, medical: medical.data, today: registrationDate };
}

async function readList(bytes: Uint8Array<ArrayBuffer>, registeredOn: DateString, today: DateString) {
  const [list, ...others] = findLists(await readSpreadsheet(bytes));
  if (!list) throw new UserError("No row with the headings “Name” and “Phone” was found. Compare the list with the template.", "file");
  if (list.rows.length === 0) throw new UserError("There are no patients below the headings.", "file");
  if (list.rows.length > MAX_IMPORT_ROWS) {
    throw new UserError(`This list has ${formatNumber(list.rows.length)} rows. Up to ${formatNumber(MAX_IMPORT_ROWS)} can be imported at once, so divide it into several files.`, "file");
  }
  const accepted: Accepted[] = [];
  const refused: Refused[] = [];
  for (const row of list.rows) {
    const checked = checkRow(list.fields, row, registeredOn, today);
    if ("problems" in checked) refused.push(checked);
    else accepted.push(checked);
  }
  return { list, otherSheets: others.map((other) => other.sheet), accepted, refused };
}

/**
 * The people of a list who are known already: the CNIC is somebody's, or the phone number or email is and the
 * name sounds the same. Families share a number, so the number alone says nothing. Names written differently
 * come first, because they are the ones to look at.
 */
async function findKnown(conn: DbOrTx, people: Accepted[]): Promise<Known[]> {
  const list = people.map(({ row, input: { fullName, phone, whatsapp, email, cnic } }) => ({ line: row, name: fullName, phone, whatsapp, email, cnic }));
  const { rows } = await conn.execute<{ line: number; name: string; phone: string; same_name: string; same_phone: string; same_line: number | null; id: string | null; code: string | null }>(sql`
    with people as (
      select null::int as line, id, patient_code as code, full_name as name, phone, whatsapp, email, cnic from patients where deleted_at is null
      union all
      select line, null, null, name, phone, whatsapp, email, cnic
      from jsonb_to_recordset(${JSON.stringify(list)}::jsonb) as l(line int, name text, phone text, whatsapp text, email text, cnic text)
    ),
    named as materialized (
      select *, case when length(name_key(name)) > 2 then name_key(name) else ' ' || lower(name) end as sound from people
    ),
    marked as (
      select named.*, mark from named, unnest(array[
        'cnic ' || cnic,
        'email ' || lower(email) || sound,
        'phone ' || right(regexp_replace(phone, '\\D', '', 'g'), 10) || sound,
        'phone ' || right(regexp_replace(whatsapp, '\\D', '', 'g'), 10) || sound
      ]) as mark
    ),
    known as (
      select distinct on (l.line) l.line, l.name, l.phone, k.name as same_name, k.phone as same_phone, k.line as same_line, k.id, k.code
      from marked l join marked k on k.mark = l.mark and (k.line is null or k.line < l.line)
      where l.line is not null
      order by l.line, lower(k.name) = lower(l.name) desc, k.line nulls first
    )
    select * from known order by lower(same_name) = lower(name), line`);
  return rows.map((r) => ({ row: r.line, name: r.name, phone: r.phone, same: { name: r.same_name, phone: r.same_phone, patient: r.id ? { id: r.id, code: r.code! } : null, row: r.same_line } }));
}

/** What an import of the list would do, for the person who decides. */
export async function checkPatientList(bytes: Uint8Array<ArrayBuffer>, { registeredOn }: ImportOptions, today: DateString) {
  const { list, otherSheets, accepted, refused } = await readList(bytes, registeredOn, today);
  const known = await findKnown(db, accepted);
  return {
    /** Other sheets of the workbook that hold a list too; only the first list is read. */
    sheet: list.sheet,
    otherSheets,
    /** Every column of the list with what it becomes, and the first cell in it as it was understood. */
    columns: list.headings.flatMap((heading, i) => {
      const cell = list.rows.find(({ cells }) => cells[i])?.cells[i] ?? null;
      if (!heading && !cell) return [];
      const field = list.fields[i];
      return { heading, becomes: field && IMPORT_COLUMNS[field].heading, cell, read: field && cell && describeCell(field, cell) };
    }),
    /** Whether the list says when the patients were last here. */
    hasLastVisits: list.fields.includes("lastVisit"),
    accepted: accepted.length,
    undated: accepted.filter((person) => person.undated).length,
    refused: { total: refused.length, rows: refused.slice(0, SHOWN) },
    known: { total: known.length, rows: known.slice(0, SHOWN) },
  };
}

export type ListCheck = Awaited<ReturnType<typeof checkPatientList>>;

/** Registers everyone in the list who can be registered and is not known yet, and returns how many they are. */
export async function importPatientList(actor: Actor, bytes: Uint8Array<ArrayBuffer>, fileName: string, { registeredOn, anyway }: ImportOptions, today: DateString, submissionId: string): Promise<number> {
  const { accepted } = await readList(bytes, registeredOn, today);
  return db.transaction(async (tx) => {
    await claimSubmission(tx, submissionId);
    const known = new Set((await findKnown(tx, accepted)).map(({ row }) => row).filter((row) => !anyway.includes(row)));
    const people = accepted.filter(({ row }) => !known.has(row));
    if (people.length === 0) throw new UserError("Nobody in this list is new: everyone is registered already.");
    for (let i = 0; i < people.length; i += ROWS_AT_ONCE) {
      const batch = people.slice(i, i + ROWS_AT_ONCE);
      const registered = await insertPatients(tx, actor, batch);
      await recordLastVisits(tx, actor, batch.flatMap(({ lastVisit }, n) => (lastVisit ? [{ patientId: registered[n].id, visitDate: lastVisit }] : [])));
    }
    await audit(tx, actor, { action: "patient.import", entityType: "patient", summary: `Imported ${pluralize(people.length, "patient")} from the list ${fileName}` });
    return people.length;
  });
}

/** The last visit a list names goes on the patient's record, so that the recall list knows how long ago it was. */
async function recordLastVisits(tx: Transaction, actor: Actor, lastVisits: { patientId: string; visitDate: DateString }[]): Promise<void> {
  if (lastVisits.length === 0) return;
  await tx.insert(visits).values(lastVisits.map((visit) => ({ ...visit, status: "completed" as const, reason: "Last visit, from the imported list", createdById: actor.id })));
}
