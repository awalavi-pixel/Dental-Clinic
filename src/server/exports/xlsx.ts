import ExcelJS from "exceljs";
import { isNumericColumn, type ColumnKind, type ReportCell, type ReportTable } from "@/lib/reports";

/** Excel workbooks with one sheet per table: typed numbers, frozen headings and totals in bold. */

const FORMATS: Record<ColumnKind, string | undefined> = {
  text: undefined,
  money: "#,##0.00",
  count: "#,##0",
  decimal: "0.0",
  percent: "0.0%",
};

const HEADER_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEAF2FB" } };
const MAX_WIDTH = 60;

/** Sheet names: at most 31 characters, none of []:*?/\ and no repeats. */
function sheetName(workbook: ExcelJS.Workbook, title: string): string {
  const clean = title.replace(/[[\]:*?/\\]/g, " ").slice(0, 31).trim();
  for (let n = 1; ; n++) {
    const name = n === 1 ? clean : `${clean.slice(0, 28)} ${n}`;
    if (!workbook.worksheets.some((s) => s.name.toLowerCase() === name.toLowerCase())) return name;
  }
}

function excelValue(cell: ReportCell, kind: ColumnKind): string | number | null {
  if (cell === null) return null;
  return kind === "text" ? String(cell) : Number(cell);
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
