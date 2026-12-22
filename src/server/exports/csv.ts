import type { ColumnKind, ReportCell, ReportColumn, ReportTable } from "@/lib/reports";

/**
 * CSV files that open correctly in Excel and Google Sheets: UTF-8 with a byte-order mark, and plain
 * numbers without thousands separators.
 */

const BOM = "\uFEFF";

/** Spreadsheets run text that starts with one of these as a formula, so a leading apostrophe keeps it text. */
const FORMULA_START = /^[=+\-@\t\r]/;

function text(value: string): string {
  const safe = FORMULA_START.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function csvCell(cell: ReportCell, kind: ColumnKind): string {
  if (cell === null) return "";
  if (kind === "text") return text(String(cell));
  if (kind === "percent") return `${(Number(cell) * 100).toFixed(1)}%`;
  return String(cell);
}

export const csvHeader = (columns: ReportColumn[]): string => columns.map((c) => text(c.label)).join(",");

export const csvRow = (cells: ReportCell[], kinds: ColumnKind[]): string => cells.map((c, i) => csvCell(c, kinds[i])).join(",");

export function csvLines(table: ReportTable): string[] {
  const kinds = table.columns.map((c) => c.kind);
  return [csvHeader(table.columns), ...table.rows.map((r) => csvRow(r.cells, r.kinds ?? kinds)), ...(table.total ? [csvRow(table.total, kinds)] : [])];
}

export function csvFile(lines: string[]): string {
  return `${BOM}${lines.join("\r\n")}\r\n`;
}

/** Several tables in one file: the heading lines, then each table under its title. */
export function csvDocument(heading: string[], tables: ReportTable[]): string {
  return csvFile([...heading.map(text), ...tables.flatMap((t) => ["", text(t.title), ...csvLines(t)])]);
}
