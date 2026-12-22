import { sql } from "drizzle-orm";
import { db, type Transaction } from "@/lib/db";
import { closedEntities } from "@/lib/audit";
import { formatDateTime } from "@/lib/dates";
import type { Permission } from "@/lib/permissions";
import type { ReportCell, ReportColumn } from "@/lib/reports";
import type { ClinicSettings } from "../services/settings";
import { csvFile, csvHeader, csvRow } from "./csv";
import { dataset, type Dataset, type DatasetKey } from "./datasets";
import { addNotesSheet, startSheet, writeWorkbook } from "./xlsx";

/** Rows read from the database at a time, so that years of records are never all in memory as objects. */
const BATCH = 2000;

type Reader = { permissions: readonly Permission[]; timeZone: string };
export type DataFile = { bytes: Uint8Array<ArrayBuffer>; rows: number };

/** Everything in one file comes from the same moment, whatever staff record meanwhile. */
function snapshot<T>(read: (tx: Transaction) => Promise<T>): Promise<T> {
  return db.transaction(read, { isolationLevel: "repeatable read", accessMode: "read only" });
}

const columnsOf = (set: Dataset): ReportColumn[] => Object.values(set.columns).map(([label, kind]) => ({ label, kind }));

async function* rowsOf(tx: Transaction, set: Dataset, { permissions, timeZone }: Reader): AsyncGenerator<ReportCell[]> {
  const at = (column: string) => sql`to_char(${sql.raw(column)} at time zone ${timeZone}, 'YYYY-MM-DD HH24:MI')`;
  await tx.execute(sql`declare export_rows no scroll cursor for ${set.query({ at, closed: closedEntities(permissions) })}`);
  for (;;) {
    const { rows } = await tx.execute<Record<string, ReportCell>>(sql`fetch forward ${sql.raw(String(BATCH))} from export_rows`);
    for (const row of rows) yield Object.entries(set.columns).map(([name, [, , labels]]) => toCell(name, row[name], labels));
    if (rows.length < BATCH) break;
  }
  await tx.execute(sql`close export_rows`);
}

function toCell(name: string, value: ReportCell | undefined, labels: Dataset["columns"][string][2]): ReportCell {
  if (value === undefined) throw new Error(`The export query does not return the column "${name}".`);
  if (value === null || !labels) return value;
  const label = typeof labels === "function" ? labels(String(value)) : labels[value];
  if (label === undefined) throw new Error(`No label for "${value}" in the export column "${name}".`);
  return label;
}

/** One table as CSV. */
export function exportCsv(key: DatasetKey, reader: Reader): Promise<DataFile> {
  const set = dataset(key);
  const columns = columnsOf(set);
  const kinds = columns.map((c) => c.kind);
  return snapshot(async (tx) => {
    const lines = [csvHeader(columns)];
    for await (const cells of rowsOf(tx, set, reader)) lines.push(csvRow(cells, kinds));
    return { bytes: new TextEncoder().encode(csvFile(lines)), rows: lines.length - 1 };
  });
}

/** One or more tables as an Excel workbook: a sheet for each, after a sheet that says what the file is. */
export function exportWorkbook(keys: DatasetKey[], reader: Reader, about: { settings: ClinicSettings; preparedBy: string; preparedAt: Date }): Promise<DataFile> {
  return snapshot(async (tx) => {
    let rows = 0;
    const bytes = await writeWorkbook(async (workbook) => {
      addNotesSheet(workbook, "About this file", [
        about.settings.name,
        `Records as of ${formatDateTime(about.preparedAt, reader.timeZone)}, exported by ${about.preparedBy}.`,
        `Amounts are in ${about.settings.currency}. Times are in the clinic's time zone, ${reader.timeZone.replace("_", " ")}.`,
        "This file holds confidential patient and financial records. Keep it as safe as the clinic's own system, and delete it when it is no longer needed.",
      ]);
      for (const key of keys) {
        const set = dataset(key);
        const sheet = startSheet(workbook, set.title, columnsOf(set));
        for await (const cells of rowsOf(tx, set, reader)) {
          sheet.add(cells);
          rows++;
        }
        sheet.end();
      }
    });
    return { bytes, rows };
  });
}
