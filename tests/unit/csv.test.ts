import { describe, expect, it } from "vitest";
import { csvDocument, csvFile, csvLines } from "@/server/exports/csv";
import type { ReportTable } from "@/lib/reports";

const table: ReportTable = {
  title: "Payments",
  columns: [
    { label: "Patient", kind: "text" },
    { label: "Amount", kind: "money" },
    { label: "Share", kind: "percent" },
  ],
  rows: [{ cells: ["Khan, Ahmed", "15000.00", 0.256] }, { cells: ['Known as "Bobby"', "0.50", null] }],
  total: ["Total", "15000.50", 1],
};

describe("CSV files", () => {
  it("quotes commas and quotation marks and writes plain numbers", () => {
    expect(csvLines(table)).toEqual(["Patient,Amount,Share", '"Khan, Ahmed",15000.00,25.6%', '"Known as ""Bobby""",0.50,', "Total,15000.50,100.0%"]);
  });

  it.each(["=HYPERLINK(1)", "+92 334", "-1+1", "@SUM(A1)", "\tx"])("keeps a spreadsheet from running %j as a formula", (value) => {
    const [, row] = csvLines({ ...table, rows: [{ cells: [value, "1.00", null] }], total: undefined });
    expect(row.replace(/^"/, "").startsWith(`'${value}`)).toBe(true);
  });

  it("keeps negative amounts as numbers", () => {
    const [, row] = csvLines({ ...table, rows: [{ cells: ["Refund", "-500.00", null] }], total: undefined });
    expect(row).toBe("Refund,-500.00,");
  });

  it("starts with a byte-order mark, so Excel reads Urdu names correctly", () => {
    expect(csvFile(["نام"])).toBe("\uFEFFنام\r\n");
    expect(csvDocument(["ARFEEN DENTAL CARE"], [table]).split("\r\n").slice(0, 4)).toEqual(["\uFEFFARFEEN DENTAL CARE", "", "Payments", "Patient,Amount,Share"]);
  });
});
