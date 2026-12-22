import { sql } from "drizzle-orm";
import ExcelJS from "exceljs";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { addMonths } from "@/lib/dates";
import { IMPORT_COLUMNS, IMPORT_FIELDS, MAX_IMPORT_ROWS } from "@/lib/patient-import";
import { exportCsv, exportWorkbook } from "@/server/exports/data-export";
import { workbookBytes } from "@/server/exports/xlsx";
import { patientTemplate } from "@/server/imports/patient-template";
import { checkPatientList, importPatientList, importSchema } from "@/server/services/patient-import";
import { getPatient, getPatientStats } from "@/server/services/patients";
import { listRecall } from "@/server/services/recall";
import { openClinic, permissionsOf, refusal, register, value, type Clinic } from "../support/clinic";

let clinic: Clinic;
beforeAll(async () => {
  clinic = await openClinic();
});

type Bytes = Uint8Array<ArrayBuffer>;

async function workbook(...sheets: [name: string, rows: ExcelJS.CellValue[][]][]): Promise<Bytes> {
  const book = new ExcelJS.Workbook();
  for (const [name, rows] of sheets) book.addWorksheet(name).addRows(rows);
  return workbookBytes(book);
}

const list = (...rows: ExcelJS.CellValue[][]) => workbook(["Patients", rows]);
const csv = (text: string) => new TextEncoder().encode(text) as Bytes;
const options = (details: Record<string, unknown> = {}) => importSchema(clinic.today).parse({ registeredOn: clinic.today, ...details });
const check = (bytes: Bytes, details?: Record<string, unknown>) => checkPatientList(bytes, options(details), clinic.today);
const importList = (bytes: Bytes, details?: Record<string, unknown>, submissionId: string = crypto.randomUUID()) =>
  importPatientList(clinic.owner, bytes, "patients.xlsx", options(details), clinic.today, submissionId);
const patientId = (name: string) => value(sql`select id from patients where full_name = ${name}`);
const registered = () => value<number>(sql`select count(*)::int from patients`);

describe("a list as clinics keep it", () => {
  it("registers everyone with what the list says about them", async () => {
    const bytes = await list(
      ["Our patients"],
      [],
      ["File no.", "Patient name", "Mobile no.", "Sex", "DOB", "Age", "Father's name", "Registration date", "Allergy", "Email", "Remarks"],
      [17, "Nida Farooq", 3001112233, "F", new Date("1990-05-03"), null, "Farooq Azam", new Date("2021-11-02"), "Penicillin", { text: "nida@example.com", hyperlink: "mailto:nida@example.com" }, { formula: '"Old file "&A4', result: "Old file 17" }],
      [18, "Tariq Jameel", "0321-4445566", "male", null, "40 years", null, "05/03/2020"],
      [],
      [19, "Saima Noor", "0322-4445566"],
    );
    const found = await check(bytes, { registeredOn: "2024-01-31" });
    expect(found).toMatchObject({ accepted: 3, undated: 1, refused: { total: 0 }, known: { total: 0 }, otherSheets: [] });
    expect(found.columns.slice(0, 5)).toEqual([
      { heading: "File no.", becomes: null, cell: "17", read: null },
      { heading: "Patient name", becomes: "Name", cell: "Nida Farooq", read: "Nida Farooq" },
      { heading: "Mobile no.", becomes: "Phone", cell: "3001112233", read: "03001112233" },
      { heading: "Sex", becomes: "Gender", cell: "F", read: "Female" },
      { heading: "DOB", becomes: "Date of birth", cell: "1990-05-03", read: "3 May 1990" },
    ]);
    const before = await registered();
    expect(await importList(bytes, { registeredOn: "2024-01-31" })).toBe(3);
    expect(await registered()).toBe(before + 3);

    const nida = await getPatient(await patientId("Nida Farooq"));
    expect(nida).toMatchObject({ phone: "03001112233", gender: "female", dateOfBirth: "1990-05-03", dobEstimated: false, guardianName: "Farooq Azam", registrationDate: "2021-11-02", email: "nida@example.com", internalNotes: "Old file 17", category: "regular", registrationSource: "other", status: "active" });
    expect(nida?.patientCode).toMatch(/^ADC-\d{6}$/);
    expect(nida?.medical).toMatchObject({ allergies: "Penicillin", conditions: [] });
    // The age is from the day the patient was entered in the list.
    expect(await getPatient(await patientId("Tariq Jameel"))).toMatchObject({ registrationDate: "2020-03-05", dateOfBirth: addMonths("2020-03-05", -40 * 12), dobEstimated: true });
    expect(await getPatient(await patientId("Saima Noor"))).toMatchObject({ registrationDate: "2024-01-31", dateOfBirth: null });
  });

  it("notes the import and every registration in the audit log", async () => {
    const { rows } = await db.execute(sql`select action, staff_name, summary, patient_id from audit_logs where action in ('patient.import', 'patient.create') order by id desc limit 4`);
    expect(rows[0]).toMatchObject({ action: "patient.import", staff_name: "Dr. Test Owner", summary: "Imported 3 patients from the list patients.xlsx" });
    expect(rows.slice(1).map((r) => r.summary)).toEqual(expect.arrayContaining([expect.stringMatching(/^Registered patient Nida Farooq \(ADC-\d{6}\)$/)]));
    expect(rows.slice(1).every((r) => r.patient_id)).toBe(true);
  });

  it("knows from the list when somebody was last here, and since when they must be registered", async () => {
    const bytes = await list(
      ["Name", "Phone", "Registration date", "Last seen"],
      ["Rubina Shah", "0311-1000001", "02/11/2021", "14/08/2023"],
      ["Danish Raza", "0311-1000002", null, new Date("2022-01-09")],
      ["Hira Mani", "0311-1000003", null, null],
      ["Not Yet", "0311-1000004", null, "31/12/2099"],
    );
    const found = await check(bytes, { registeredOn: "2022-06-30" });
    expect(found).toMatchObject({ hasLastVisits: true, accepted: 3, undated: 1, refused: { rows: [{ row: 5, problems: ["Last visit “31 Dec 2099”: This day has not come yet."] }] } });
    await importList(bytes, { registeredOn: "2022-06-30" });
    const people = await Promise.all(
      ["Rubina Shah", "Danish Raza", "Hira Mani"].map(async (name) => {
        const id = await patientId(name);
        const [{ registrationDate }, { totalVisits, lastVisit }] = [(await getPatient(id))!, await getPatientStats(id)];
        return { registrationDate, totalVisits, lastVisit };
      }),
    );
    expect(people).toEqual([
      { registrationDate: "2021-11-02", totalVisits: 1, lastVisit: "2023-08-14" },
      { registrationDate: "2022-01-09", totalVisits: 1, lastVisit: "2022-01-09" },
      { registrationDate: "2022-06-30", totalVisits: 0, lastVisit: null },
    ]);
    const { rows } = await listRecall({ why: "absent", q: "0311-100000", page: 1 }, clinic.settings, clinic.today);
    expect(rows.map((r) => [r.fullName, r.lastSeen, r.lastVisitOn])).toEqual([
      ["Rubina Shah", "2023-08-14", "2023-08-14"],
      ["Hira Mani", "2022-06-30", null],
      ["Danish Raza", "2022-01-09", "2022-01-09"],
    ]);
  });

  it("goes by the rules of the registration form, and says what to correct", async () => {
    const { accepted, refused } = await check(
      await list(
        ["Name", "Phone", "CNIC", "Date of birth", "Registered on", "Email", "Address"],
        ["Good Row", "0300-0000001"],
        ["Two Numbers", "0300 1234567 / 0321 7654321"],
        ["Odd Card", "0300-0000002", "42101"],
        ["Not Born", "0300-0000003", null, "01/01/2025", "01/01/2024"],
        ["From Tomorrow", "0300-0000004", null, null, "31/12/2099"],
        [null, "0300-0000005", null, null, null, "not an email"],
        ["Long Address", "0300-0000006", null, null, null, null, "x".repeat(301)],
      ),
    );
    expect(accepted).toBe(1);
    expect(refused.rows.map(({ row, problems }) => [row, ...problems])).toEqual([
      [3, "Phone “0300 1234567 / 0321 7654321”: Enter a valid phone number."],
      [4, "CNIC “42101”: CNIC format: 42101-1234567-1."],
      [5, "Date of birth “1 Jan 2025”: Date of birth cannot be after the registration date."],
      [6, "Registered on “31 Dec 2099”: This day has not come yet."],
      [7, "Name is missing.", "Email “not an email”: Enter a valid email address."],
      [8, `Address “${"x".repeat(301)}”: Maximum 300 characters.`],
    ]);
  });
});

describe("people who are known already", () => {
  it("are left out: the same number and a name that sounds the same, the same CNIC, or twice in the list", async () => {
    const ayesha = await register(clinic, { fullName: "Ayesha Siddiqui", phone: "0333-1000001", whatsapp: "0333-1000002", email: "ayesha@example.com", cnic: "42101-7654321-1" });
    const bytes = await list(
      ["Name", "Phone", "CNIC", "Email"],
      ["Aisha Siddiqi", "+92 333 1000001"],
      ["Ayesha Siddiqui", "03331000002"],
      ["Mrs. Siddiqui", "0333-1000009", 4210176543211],
      ["Ayesha Siddiqui", "0333-1000008", null, "Ayesha@Example.com"],
      ["Hamza Siddiqui", "0333-1000001"],
      ["Ayesha Siddiqui", "0333-1000007"],
      ["Saima Malik", "0333-1000001"],
      ["Saeema Malik", "923331000001"],
    );
    const { accepted, known } = await check(bytes);
    expect(accepted).toBe(8);
    const same = { patient: { id: ayesha.id, code: ayesha.patientCode }, row: null, name: "Ayesha Siddiqui", phone: "0333-1000001" };
    // Names that differ come first: those are the ones to look at.
    expect(known.rows.map(({ row, same }) => [row, same])).toEqual([
      [2, same],
      [4, same],
      [9, { patient: null, row: 8, name: "Saima Malik", phone: "0333-1000001" }],
      [3, same],
      [5, same],
    ]);
    // A brother on the family's number, a namesake with another number, and the row ticked as somebody else
    expect(await importList(bytes, { anyway: ["9"] })).toBe(4);
    expect(await value(sql`select string_agg(full_name, ', ' order by patient_code) from (select full_name, patient_code from patients order by patient_code desc limit 4) p`)).toBe("Hamza Siddiqui, Ayesha Siddiqui, Saima Malik, Saeema Malik");
  });

  it("include everyone from the last import, so a corrected list can be imported again", async () => {
    const rows = [["Name", "Phone"], ["Uzma Bano", "0344-1000001"], ["علی رضا", "0344-1000002"], ["Asad Mir", "wrong"]];
    expect(await importList(await list(...rows))).toBe(2);
    expect(await refusal(importList(await list(...rows)))).toBe("Nobody in this list is new: everyone is registered already.");
    rows[3][1] = "0344-1000003";
    expect(await importList(await list(...rows))).toBe(1);
    expect(await value<number>(sql`select count(*)::int from patients where phone like '0344-100000%'`)).toBe(3);
  });

  it("are not taken from the archive", async () => {
    const { id } = await register(clinic, { fullName: "Gone Long Ago", phone: "0355-1000001" });
    await db.execute(sql`update patients set deleted_at = now() where id = ${id}`);
    expect((await check(await list(["Name", "Phone"], ["Gone Long Ago", "0355-1000001"]))).known.total).toBe(0);
  });

  it("does not register anyone twice when the answer to the first attempt was lost", async () => {
    const bytes = await list(["Name", "Phone"], ["Only Once", "0366-1000001"], ["Twin One", "0366-1000002"], ["Twin One", "0366-1000002"]);
    const number = crypto.randomUUID();
    const attempts = await Promise.allSettled([importList(bytes, { anyway: ["4"] }, number), importList(bytes, { anyway: ["4"] }, number)]);
    expect(attempts.filter((a) => a.status === "fulfilled")).toHaveLength(1);
    expect(await value<number>(sql`select count(*)::int from patients where phone like '0366-%'`)).toBe(3);
  });
});

describe("files", () => {
  it.each([
    ["commas", "Name,Phone,Address\r\n\"Khan, Bilal\",0377-1000001,\"House 1\nBlock 2\"\r\n"],
    ["semicolons and a byte order mark", "\ufeffName;Phone;Address\r\nKhan, Bilal;0377-1000001;\"House 1\nBlock 2\"\r\n"],
    ["tabs", "Name\tPhone\tAddress\nKhan, Bilal\t0377-1000001\t\"House 1\nBlock 2\""],
  ])("reads CSV with %s", async (_, text) => {
    const { accepted, columns } = await check(csv(text));
    expect(accepted).toBe(1);
    expect(columns.map((c) => c.cell)).toEqual(["Khan, Bilal", "0377-1000001", "House 1\nBlock 2"]);
  });

  it("reads the first list of a workbook and names the others", async () => {
    const people = [["Name", "Phone"], ["Somebody", "0388-1000001"]];
    const found = await check(await workbook(["Notes", [["Ask Hina about the numbers"]]], ["2024", people], ["2023", people], ["2022", people]));
    expect(found).toMatchObject({ sheet: "2024", otherSheets: ["2023", "2022"], accepted: 1 });
  });

  it("says what is wrong with a file it cannot read", async () => {
    const refused = (bytes: Bytes) => refusal(check(bytes));
    expect(await refused(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1]))).toMatch(/old Excel format/);
    expect(await refused(new Uint8Array([0x50, 0x4b, 3, 4, 1, 2, 3]))).toBe("This file is not an Excel workbook, or it is damaged.");
    expect(await refused(new Uint8Array([0x4e, 0x61, 0xe9, 0x2c]))).toMatch(/neither an Excel workbook nor a CSV file/); // Naé, in Windows-1252
    expect(await refused(csv("Name,Phone\n\"Bilal,0300"))).toMatch(/cannot be read/);
    expect(await refused(csv("Name,Address\nBilal,House 1"))).toMatch(/headings “Name” and “Phone”/);
    expect(await refused(csv("Name,Phone\n\n"))).toBe("There are no patients below the headings.");
    expect(await refused(csv(`Name,Phone\n${"Bilal,0300-1234567\n".repeat(MAX_IMPORT_ROWS + 1)}`))).toMatch(/^This list has 5,001 rows\. Up to 5,000/);
  });

  it("offers a template that can be filled in and imported", async () => {
    const book = new ExcelJS.Workbook();
    await book.xlsx.load((await patientTemplate()).buffer);
    expect(await refusal(check(await workbookBytes(book)))).toBe("There are no patients below the headings.");
    expect(book.worksheets.map((s) => s.name)).toEqual(["Patients", "How to fill it in"]);
    book.worksheets[0].addRow(IMPORT_FIELDS.map((field) => IMPORT_COLUMNS[field].example));
    const filled = await workbookBytes(book);
    const found = await check(filled);
    expect(found).toMatchObject({ accepted: 1, refused: { total: 0 }, otherSheets: [] });
    expect(found.columns.map((c) => c.becomes)).toEqual(IMPORT_FIELDS.map((field) => IMPORT_COLUMNS[field].heading));
    await importList(filled);
    expect(await getPatientStats(await patientId("Ayesha Khan"))).toMatchObject({ lastVisit: "2025-08-14" });
    expect(await getPatient(await patientId("Ayesha Khan"))).toMatchObject({ dateOfBirth: "1990-03-15", registrationDate: "2021-11-02", registrationSource: "referral", referredByName: "Bilal Ahmed", medical: { allergies: "Penicillin", medicalAlerts: "Takes blood thinners" } });
  });

  it("reads this app's own export, for a clinic that moves to another installation", async () => {
    const reader = { permissions: await permissionsOf("owner"), timeZone: clinic.settings.timezone };
    const living = await value<number>(sql`select count(*)::int from patients where deleted_at is null`);
    const files = [(await exportCsv("patients", reader)).bytes, (await exportWorkbook(["patients"], reader, { settings: clinic.settings, preparedBy: "Test", preparedAt: new Date() })).bytes];
    for (const bytes of files) {
      const { accepted, refused, known, columns } = await check(bytes);
      expect([refused.rows, accepted, known.total]).toEqual([[], living + 1, living]); // the archived patient is in the file too
      expect(columns.filter((c) => !c.becomes).map((c) => c.heading)).toEqual(["Patient ID", "Status", "Date of birth estimated", "Assigned dentist", "Why inactive"]);
    }
  });
});
