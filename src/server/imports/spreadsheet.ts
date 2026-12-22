import { Readable } from "node:stream";
import ExcelJS from "exceljs";
import { UserError } from "@/lib/action-result";
import { startsWith } from "@/lib/files";

/** Reads the lists clinics keep in Excel or save as CSV, as text. Days come as 2026-03-15, however the cell shows them. */

export type Sheet = { name: string; rows: SheetRow[] };
/** A row that is not empty, with the number it has in Excel and its cells up to the last one that is filled in. */
export type SheetRow = { number: number; cells: string[] };

function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  // ExcelJS gives what the cell shows as UTC. A number too large for a day is shown by Excel as ##### as well.
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "#####" : value.toISOString().slice(0, 10);
  if (typeof value !== "object") return String(value);
  if ("richText" in value) return value.richText.map((part) => part.text).join("");
  if ("hyperlink" in value) return cellText(value.text);
  if ("error" in value) return value.error;
  return cellText(value.result); // a formula
}

async function openWorkbook(bytes: Uint8Array<ArrayBuffer>): Promise<ExcelJS.Workbook> {
  const workbook = new ExcelJS.Workbook();
  if (startsWith(bytes, [0x50, 0x4b])) {
    // A zip file, which a workbook is, and some other documents are too.
    await workbook.xlsx.load(bytes.buffer).catch(() => {
      throw new UserError("This file is not an Excel workbook, or it is damaged.", "file");
    });
    return workbook;
  }
  if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0])) {
    throw new UserError("This workbook is in the old Excel format (.xls) or protected with a password. Open it in Excel and save it as “Excel Workbook (.xlsx)” without a password.", "file");
  }
  const text = csvText(bytes);
  const heading = text.slice(0, text.indexOf("\n"));
  const [delimiter] = [",", ";", "\t"].sort((a, b) => heading.split(b).length - heading.split(a).length);
  // Exports, this app's own too, put an apostrophe before text that a spreadsheet would run as a formula, such as +92 300 1234567.
  const map = (cell: string) => cell.replace(/^'(?=[=+@-])/, "");
  await workbook.csv.read(Readable.from([text]), { parserOptions: { delimiter }, map }).catch(() => {
    throw new UserError("This CSV file cannot be read. Save the list as an Excel workbook (.xlsx) and choose that file.", "file");
  });
  return workbook;
}

function csvText(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new UserError("This file is neither an Excel workbook nor a CSV file in UTF-8. Save the list as an Excel workbook (.xlsx) and choose that file.", "file");
  }
}

export async function readSpreadsheet(bytes: Uint8Array<ArrayBuffer>): Promise<Sheet[]> {
  const workbook = await openWorkbook(bytes);
  return workbook.worksheets.map((sheet) => {
    const rows: SheetRow[] = [];
    sheet.eachRow((row, number) => {
      const filled: (string | undefined)[] = [];
      row.eachCell((cell, column) => {
        const text = cellText(cell.value).trim();
        if (text) filled[column - 1] = text;
      });
      if (filled.length) rows.push({ number, cells: Array.from(filled, (text = "") => text) });
    });
    return { name: sheet.name, rows };
  });
}
