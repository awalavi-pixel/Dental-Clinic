import { describe, expect, it } from "vitest";
import { describeCell, IMPORT_COLUMNS, IMPORT_FIELDS, readHeadings, readRow, type ImportField } from "@/lib/patient-import";

const cell = (field: ImportField, text: string) => readRow([field], [text]).values[field];
const problem = (field: ImportField, text: string) => readRow([field], [text]).problems[0];

describe("the headings of a list", () => {
  it("are recognised however they are written", () => {
    expect(readHeadings(["S. No", "PATIENT NAME", "Mobile No.", "Father's Name:", "D.O.B"])).toEqual([null, "fullName", "phone", "guardianName", "dateOfBirth"]);
  });

  it("include every one of the template, each for its own column", () => {
    const headings = IMPORT_FIELDS.map((field) => IMPORT_COLUMNS[field].heading);
    expect(readHeadings(headings)).toEqual(IMPORT_FIELDS);
  });

  it("are not confused by a second column for the same thing: the template's heading wins, then the first", () => {
    expect(readHeadings(["Contact", "Name", "Phone"])).toEqual([null, "fullName", "phone"]);
    expect(readHeadings(["Name", "Mobile", "Telephone"])).toEqual(["fullName", "phone", null]);
    expect(readHeadings(["Patient ID", "Name", "Phone"])).toEqual([null, "fullName", "phone"]);
  });

  it("need a name and a phone number", () => {
    expect(readHeadings(["Name", "Address"])).toBeNull();
    expect(readHeadings(["ARFEEN DENTAL CARE"])).toBeNull();
  });
});

describe("a cell", () => {
  it("gets back the zero a spreadsheet dropped from a phone number", () => {
    expect(["3001234567", "0300-1234567", "+92 300 1234567", "923001234567", "2134567890"].map((text) => cell("phone", text))).toEqual(["03001234567", "0300-1234567", "+92 300 1234567", "923001234567", "02134567890"]);
  });

  it("holds a date with the day first", () => {
    expect(["1990-03-15", "15/03/1990", "15-3-1990", "15 Mar 1990", "15-Mar-1990"].map((text) => cell("dateOfBirth", text))).toEqual(Array(5).fill("1990-03-15"));
    expect(describeCell("dateOfBirth", "03/05/1990")).toBe("3 May 1990");
    expect(problem("dateOfBirth", "03/15/1990")).toBe("Date of birth “03/15/1990”: Write the day, month and year, such as 15/03/1990.");
    expect(problem("dateOfBirth", "15/03/90")).toBeDefined();
  });

  it("holds an age in years", () => {
    expect(["36", "36 years", "36 yrs.", "0"].map((text) => cell("ageYears", text))).toEqual(["36", "36", "36", "0"]);
    expect([problem("ageYears", "121"), problem("ageYears", "thirty"), problem("ageYears", "36.5")]).toEqual(Array(3).fill(expect.stringContaining("Write the age in years")));
  });

  it("holds one of the words staff know", () => {
    expect(["Male", "FEMALE", "m", "F", "other"].map((text) => cell("gender", text))).toEqual(["male", "female", "male", "female", "other"]);
    expect(["Walk-in", "walk in", "Phone call", "whatsapp"].map((text) => cell("registrationSource", text))).toEqual(["walk_in", "walk_in", "phone", "whatsapp"]);
    expect(cell("category", "staff/family")).toBe("staff_family");
    expect(problem("gender", "Lady")).toBe("Gender “Lady”: Use one of these: Male, Female, Other.");
  });
});

describe("the template's drop-down lists", () => {
  it("fit into Excel, which takes 255 characters with a comma between the choices", () => {
    for (const { kind } of Object.values(IMPORT_COLUMNS)) {
      expect((kind.choices ?? []).join(",").length).toBeLessThanOrEqual(255);
      expect((kind.choices ?? []).filter((choice) => /[,"]/.test(choice))).toEqual([]);
    }
  });
});

describe("a row", () => {
  it("says everything that is wrong with it", () => {
    const { values, problems } = readRow(["fullName", null, "phone", "gender", "ageYears"], ["", "17", "", "x", "old"]);
    expect(values).toEqual({});
    expect(problems).toHaveLength(4);
    expect(problems.slice(2)).toEqual(["Name is missing.", "Phone is missing."]);
  });

  it("leaves out empty cells and columns that are not imported", () => {
    expect(readRow(["fullName", null, "phone", "city"], ["Ayesha Khan", "17", "0300-1234567"])).toEqual({ values: { fullName: "Ayesha Khan", phone: "0300-1234567" }, problems: [] });
  });
});
