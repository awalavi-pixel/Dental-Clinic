import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { readSpreadsheet } from "@/server/imports/spreadsheet";

async function sheetOf(fill: (sheet: ExcelJS.Worksheet) => void) {
  const workbook = new ExcelJS.Workbook();
  fill(workbook.addWorksheet("Patients"));
  const [sheet] = await readSpreadsheet(new Uint8Array(await workbook.xlsx.writeBuffer()));
  return sheet;
}

describe("an Excel sheet", () => {
  it("comes as the text its cells show", async () => {
    const { name, rows } = await sheetOf((sheet) => {
      sheet.addRow(["  Ayesha ", 3001234567, new Date("1990-03-15"), true]);
      sheet.addRow([{ richText: [{ text: "Bilal " }, { font: { bold: true }, text: "Khan" }] }, { formula: "1+1", result: 2 }, { text: "b@example.com", hyperlink: "mailto:b@example.com" }, { error: "#N/A" }]);
    });
    expect(name).toBe("Patients");
    expect(rows.map((row) => row.cells)).toEqual([
      ["Ayesha", "3001234567", "1990-03-15", "true"],
      ["Bilal Khan", "2", "b@example.com", "#N/A"],
    ]);
  });

  it("is only as wide as what is filled in, and leaves out empty rows", async () => {
    const { rows } = await sheetOf((sheet) => {
      sheet.addRow(["Name", "Phone"]);
      sheet.addRow([]);
      const row = sheet.addRow(["Ayesha"]);
      row.getCell(16_384).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFF00" } };
      sheet.addRow([null, null, "a remark"]);
      sheet.addRow([" "]);
    });
    expect(rows).toEqual([
      { number: 1, cells: ["Name", "Phone"] },
      { number: 3, cells: ["Ayesha"] },
      { number: 4, cells: ["", "", "a remark"] },
    ]);
  });

  it("gives every row of a merged cell its text", async () => {
    const { rows } = await sheetOf((sheet) => {
      sheet.addRow(["Ayesha", "House 12"]);
      sheet.addRow(["Bilal"]);
      sheet.mergeCells("B1:B2");
    });
    expect(rows.map((row) => row.cells)).toEqual([["Ayesha", "House 12"], ["Bilal", "House 12"]]);
  });

  it("shows a phone number that was formatted as a date like Excel does", async () => {
    const { rows } = await sheetOf((sheet) => {
      sheet.addRow(["Ayesha", 3001234567]).getCell(2).numFmt = "dd/mm/yyyy";
    });
    expect(rows[0].cells).toEqual(["Ayesha", "#####"]);
  });
});
