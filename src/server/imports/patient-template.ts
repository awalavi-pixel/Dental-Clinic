import ExcelJS from "exceljs";
import { IMPORT_COLUMNS, IMPORT_FIELDS, MAX_IMPORT_ROWS } from "@/lib/patient-import";
import { HEADER_FILL, workbookBytes } from "../exports/xlsx";

declare module "exceljs" {
  interface Worksheet {
    /** Rules for ranges of cells; ExcelJS has them, but its types leave them out. */
    dataValidations: { add(range: string, rule: DataValidation): void };
  }
}

/** An empty list of patients to fill in: the headings, lists to choose from where only certain words will do, and a sheet that explains every column. */
export async function patientTemplate(): Promise<Uint8Array<ArrayBuffer>> {
  const workbook = new ExcelJS.Workbook();
  const columns = IMPORT_FIELDS.map((field) => IMPORT_COLUMNS[field]);

  const list = workbook.addWorksheet("Patients", { views: [{ state: "frozen", ySplit: 1 }] });
  list.columns = columns.map((c) => ({ header: c.heading, width: Math.max(14, c.example.length + 2), style: { numFmt: c.kind.format ?? "@" } }));
  columns.forEach((c, i) => {
    if (!c.kind.choices) return;
    const letter = list.getColumn(i + 1).letter;
    list.dataValidations.add(`${letter}2:${letter}${MAX_IMPORT_ROWS + 1}`, { type: "list", allowBlank: true, showErrorMessage: true, formulae: [`"${c.kind.choices.join(",")}"`] });
  });

  const help = workbook.addWorksheet("How to fill it in", { views: [{ state: "frozen", ySplit: 1 }] });
  help.columns = [
    { header: "Column", width: 22 },
    { header: "What to write", width: 90 },
    { header: "Example", width: 40 },
  ];
  for (const c of columns) help.addRow([c.heading, c.help, c.example]);

  for (const sheet of [list, help]) {
    sheet.getRow(1).eachCell((cell) => {
      cell.font = { bold: true };
      cell.fill = HEADER_FILL;
      cell.numFmt = "@";
    });
  }
  return workbookBytes(workbook);
}
