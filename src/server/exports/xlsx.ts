import { Writable } from "node:stream";
import ExcelJS from "exceljs";
import { UserError } from "@/lib/action-result";
import { isNumericColumn, type ColumnKind, type ReportCell, type ReportColumn, type ReportTable } from "@/lib/reports";

/** Excel workbooks with one sheet per table: typed numbers and dates, frozen headings and totals in bold. */

const FORMATS: Record<ColumnKind, string | undefined> = {
  text: undefined,
  money: "#,##0.00",
  count: "#,##0",
  decimal: "0.0",
  percent: "0.0%",
  quantity: "#,##0.##",
  date: "yyyy-mm-dd",
  datetime: "yyyy-mm-dd hh:mm",
};

export const HEADER_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEAF2FB" } };
const MAX_WIDTH = 60;

/** Sheet names: at most 31 characters, none of []:*?/\ and no repeats. */
function sheetName(workbook: ExcelJS.Workbook, title: string): string {
  const clean = title.replace(/[[\]:*?/\\]/g, " ").slice(0, 31).trim();
  for (let n = 1; ; n++) {
    const name = n === 1 ? clean : `${clean.slice(0, 28)} ${n}`;
    if (!workbook.worksheets.some((s) => s.name.toLowerCase() === name.toLowerCase())) return name;
  }
}

function excelValue(cell: ReportCell, kind: ColumnKind): string | number | Date | null {
  if (cell === null) return null;
  switch (kind) {
    case "text":
      return String(cell);
    // Excel has no time zones and ExcelJS writes a date's UTC fields, so the clinic's clock time goes in as UTC.
    case "date":
      return new Date(`${cell}T00:00:00Z`);
    case "datetime":
      return new Date(`${String(cell).replace(" ", "T")}:00Z`);
    default:
      return Number(cell);
  }
}

/** Adds a table as a sheet. `heading` lines go above it (the report's name, period and currency on the first sheet). */
export function addTableSheet(workbook: ExcelJS.Workbook, table: ReportTable, heading: string[] = []): void {
  const top = heading.length ? heading.length + 1 : 0;
  const sheet = workbook.addWorksheet(sheetName(workbook, table.title), { views: [{ state: "frozen", ySplit: top + 1 }] });
  heading.forEach((line, i) => {
    const cell = sheet.getCell(i + 1, 1);
    cell.value = line;
    cell.font = { bold: i === 0, size: i === 0 ? 14 : 11 };
  });

  const kinds = table.columns.map((c) => c.kind);
  const header = sheet.getRow(top + 1);
  table.columns.forEach((column, i) => {
    const cell = header.getCell(i + 1);
    cell.value = column.label;
    cell.font = { bold: true };
    cell.fill = HEADER_FILL;
    cell.alignment = { horizontal: isNumericColumn(table, i) ? "right" : "left" };
  });

  const writeRow = (cells: ReportCell[], rowKinds: ColumnKind[], bold: boolean) => {
    const row = sheet.addRow(cells.map((c, i) => excelValue(c, rowKinds[i])));
    row.eachCell((cell, i) => {
      const format = FORMATS[rowKinds[i - 1]];
      if (format) cell.numFmt = format;
      if (bold) cell.font = { bold: true };
    });
  };
  for (const row of table.rows) writeRow(row.cells, row.kinds ?? kinds, false);
  if (table.total) writeRow(table.total, kinds, true);

  if (table.note) {
    sheet.addRow([]);
    sheet.addRow([table.note]).getCell(1).font = { italic: true, color: { argb: "FF64748B" } };
  }

  table.columns.forEach((column, i) => {
    const lengths = [...table.rows.map((r) => r.cells[i]), table.total?.[i] ?? null].map((c) => (c === null ? 0 : String(c).length + 2));
    sheet.getColumn(i + 1).width = Math.min(MAX_WIDTH, Math.max(12, column.label.length + 2, ...lengths));
  });
}

export async function workbookBytes(workbook: ExcelJS.Workbook): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await workbook.xlsx.writeBuffer());
}

/* ------------------------------------------------------------ long exports */

export type WorkbookWriter = ExcelJS.stream.xlsx.WorkbookWriter;

/** Rows an Excel sheet holds, the heading included. */
const SHEET_ROWS = 1_048_576;

const WIDTHS: Record<ColumnKind, number> = { text: 24, money: 14, count: 10, decimal: 10, percent: 10, quantity: 12, date: 12, datetime: 17 };

/** Builds a workbook whose rows are written away as they come, for exports too long to keep as cells. */
export async function writeWorkbook(write: (workbook: WorkbookWriter) => Promise<void>): Promise<Uint8Array<ArrayBuffer>> {
  const chunks: Buffer[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, done) {
      chunks.push(chunk);
      done();
    },
  });
  const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({ stream, useStyles: true });
  await write(workbook);
  await workbook.commit();
  return new Uint8Array(Buffer.concat(chunks));
}

/** Starts a sheet with a heading row that stays in view and can filter. Call `end` after its last row. */
export function startSheet(workbook: WorkbookWriter, title: string, columns: ReportColumn[]) {
  const sheet = workbook.addWorksheet(title, { views: [{ state: "frozen", ySplit: 1 }] });
  sheet.columns = columns.map((c) => ({ header: c.label, width: Math.max(WIDTHS[c.kind], c.label.length + 4), style: { numFmt: FORMATS[c.kind] } }));
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
  const header = sheet.getRow(1);
  header.eachCell((cell) => {
    cell.font = { bold: true };
    cell.fill = HEADER_FILL;
  });
  header.commit();
  let rows = 1;
  return {
    add(cells: ReportCell[]) {
      if (++rows > SHEET_ROWS) throw new UserError(`${title} has more rows than an Excel sheet can hold. Download it as CSV instead.`);
      sheet.addRow(cells.map((cell, i) => excelValue(cell, columns[i].kind))).commit();
    },
    end: () => sheet.commit(),
  };
}

/** A first sheet with a few lines about the file. */
export function addNotesSheet(workbook: WorkbookWriter, title: string, lines: string[]): void {
  const sheet = workbook.addWorksheet(title);
  sheet.columns = [{ width: 90 }];
  lines.forEach((line, i) => {
    const row = sheet.addRow([line]);
    if (i === 0) row.getCell(1).font = { bold: true, size: 14 };
    row.commit();
  });
  sheet.commit();
}
