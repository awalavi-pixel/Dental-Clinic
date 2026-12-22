import { sql } from "drizzle-orm";
import ExcelJS from "exceljs";
import { beforeAll, describe, expect, it } from "vitest";
import { addDays, type DateRange } from "@/lib/dates";
import { money, sum } from "@/lib/money";
import { GRANULARITIES, REPORT_KEYS, type ReportTable } from "@/lib/reports";
import { workbookBytes, addTableSheet } from "@/server/exports/xlsx";
import { exportCsv, exportWorkbook } from "@/server/exports/data-export";
import { DATASET_KEYS, dataset, exportableDatasets } from "@/server/exports/datasets";
import { changeAppointmentStatus } from "@/server/services/appointments";
import { voidInvoice, voidPayment } from "@/server/services/billing";
import { closeDay, closingSchema } from "@/server/services/closing";
import { dayOffSchema, saveDayOff } from "@/server/services/days-off";
import { createExpense, expenseSchema, removeExpense } from "@/server/services/expenses";
import { financeByPeriod, financialSummary, outstandingByPeriod, outstandingOn, receivables, revenueByDentist, revenueByTreatment, topPatients } from "@/server/services/finance-analytics";
import { createFollowUp, newFollowUpSchema } from "@/server/services/followups";
import { createItem, newItemSchema, saveSupplier, supplierSchema } from "@/server/services/inventory";
import { createLabOrder, newLabOrderSchema } from "@/server/services/lab";
import { patientsByPeriod, patientSummary } from "@/server/services/patient-analytics";
import { getPatientStats } from "@/server/services/patients";
import { createPrescription, newPrescriptionSchema } from "@/server/services/prescriptions";
import { buildExport } from "@/server/services/reports";
import { createPlan, planSchema } from "@/server/services/treatment-plans";
import { bill, book, openClinic, pay, permissionsOf, register, treat, treatmentId, value, type Clinic } from "../support/clinic";

let clinic: Clinic;
let range: DateRange;
const tz = () => clinic.settings.timezone;
const text = (query: ReturnType<typeof sql>) => value(sql`select (${query})::text`);

/** Three months of a small clinic: amounts that do not divide evenly, voided records and work at midnight. */
beforeAll(async () => {
  clinic = await openClinic();
  range = { from: addDays(clinic.today, -90), to: clinic.today };
  const catalogue = await Promise.all(["Teeth Filling", "Root Canal Treatment", "Dental Crowns", "Scaling & Polishing"].map(treatmentId));
  for (let i = 0; i < 24; i++) {
    const day = addDays(range.from, i * 4 - 2);
    const { id: patientId } = await register(clinic, { registrationDate: day, referredByName: i % 5 ? null : "A friend", registrationSource: i % 2 ? "walk_in" : "facebook" });
    const invoiceId = await bill(clinic, patientId, {
      issueDate: day,
      dueDate: addDays(day, 30),
      dentistId: i % 3 ? clinic.dentist.id : i % 2 ? clinic.owner.id : null,
      items: [
        { treatmentId: catalogue[i % 4], unitPrice: `${1000 + i * 333}.33`, quantity: 1 + (i % 3) },
        { treatmentId: catalogue[(i + 1) % 4], unitPrice: "777.77", ...(i % 4 ? {} : { discountKind: "percent" as const, discountValue: "7.5" }) },
        { description: "Mouthwash", unitPrice: i % 6 ? "0" : "33.33" },
      ],
      ...(i % 2 ? { invoiceDiscountKind: "percent" as const, invoiceDiscountValue: "3.33" } : {}),
      ...(i % 2 || i % 4 === 0 ? { discountReason: "Regular patient", discountAuthorizedById: clinic.owner.id } : {}),
    });
    const [paid, cancelled] = [i % 3 !== 0, i % 8 === 7];
    const receipts = paid ? [await pay(clinic, patientId, invoiceId, `${500 + i}.01`, { paidOn: day, paidTime: i % 2 ? "00:00" : "23:59", method: i % 4 ? "cash" : "card" })] : [];
    if (paid) await pay(clinic, patientId, invoiceId, "100.10", { paidOn: addDays(day, 5) > clinic.today ? clinic.today : addDays(day, 5) });
    if (i % 5 === 4 && receipts.length) await voidPayment(clinic.owner, receipts[0].id, "Entered twice", clinic.settings);
    if (cancelled && !paid) await voidInvoice(clinic.owner, invoiceId, "Wrong patient", clinic.settings);
    if (i % 4 === 0) await treat(clinic, patientId, { performedOn: day < range.from ? range.from : day, procedures: [{ treatmentId: catalogue[0], teeth: ["36"], unitPrice: "3000" }] });
    const { id: expenseId } = await createExpense(clinic.owner, expenseSchema(clinic.today).parse({ expenseDate: day, category: i % 2 ? "rent" : "utilities", amount: `${200 + i}.99`, paymentMethod: "cash", description: "Bill" }), null, "PKR", crypto.randomUUID());
    if (i % 7 === 6) await removeExpense(clinic.owner, expenseId, "Entered twice", "PKR");
  }
});

describe("the financial report", () => {
  it("agrees with the records, counted separately", async () => {
    const summary = await financialSummary(range, tz());
    const issued = sql`from invoices where status <> 'void' and issue_date between ${range.from} and ${range.to}`;
    const received = sql`from payments where status = 'completed' and (paid_at at time zone ${tz()})::date between ${range.from}::date and ${range.to}::date`;
    const spent = sql`from expenses where deleted_at is null and expense_date between ${range.from} and ${range.to}`;
    expect(summary).toMatchObject({
      billed: await text(sql`select sum(total) ${issued}`),
      unpaid: await text(sql`select sum(balance) ${issued}`),
      discounts: await text(sql`select sum(subtotal - total) ${issued}`),
      collected: await text(sql`select sum(amount) ${received}`),
      expenses: await text(sql`select sum(amount) ${spent}`),
    });
    expect(Number(summary.billed)).toBeGreaterThan(0);
    expect(summary.net).toBe(money(summary.collected).minus(summary.expenses).toFixed(2));
  });

  it.each(GRANULARITIES)("adds up to the same totals %s by period", async (granularity) => {
    const summary = await financialSummary(range, tz());
    const periods = await financeByPeriod(range, granularity, tz());
    const total = (key: "billed" | "discounts" | "collected" | "expenses" | "net") => sum(periods.map((p) => p[key])).toFixed(2);
    expect({ billed: total("billed"), discounts: total("discounts"), collected: total("collected"), expenses: total("expenses"), net: total("net") }).toEqual({
      billed: summary.billed,
      discounts: summary.discounts,
      collected: summary.collected,
      expenses: summary.expenses,
      net: summary.net,
    });
  });

  it("shares every rupee billed out over treatments and dentists, discounts included", async () => {
    const summary = await financialSummary(range, tz());
    const treatments = await revenueByTreatment(range);
    expect(sum(treatments.map((t) => t.amount)).toFixed(2)).toBe(summary.billed);
    expect(treatments.map((t) => t.name)).toContain("Mouthwash");
    const dentists = await revenueByDentist(range, tz());
    expect(sum(dentists.map((d) => d.billed)).toFixed(2)).toBe(summary.billed);
    expect(sum(dentists.map((d) => d.collected)).toFixed(2)).toBe(summary.collected);
    expect(dentists.map((d) => d.name)).toEqual(expect.arrayContaining(["Dr. Test Owner", "Dr. Test Dentist", null]));
  });

  it("knows what was owed at the end of any day", async () => {
    const owed = await receivables(clinic.today);
    expect(await outstandingOn(clinic.today, tz())).toBe(owed.amount);
    expect(sum(Object.values(owed.amounts)).toFixed(2)).toBe(owed.amount);
    expect(await outstandingOn(addDays(range.from, -30), tz())).toBe("0.00");
    const middle = addDays(clinic.today, -45);
    expect(await outstandingOn(middle, tz())).toBe(
      await text(sql`select (select sum(total) from invoices where status <> 'void' and issue_date <= ${middle}) - (select sum(amount) from payments where status = 'completed' and (paid_at at time zone ${tz()})::date <= ${middle}::date)`),
    );
  });

  it("ranks patients by what they have paid since they first came, as their own pages show it", async () => {
    const best = await topPatients(5);
    expect(best).toHaveLength(5);
    const stats = await Promise.all(best.map((p) => getPatientStats(p.patientId)));
    expect(best.map(({ billed, paid }) => ({ billed, paid }))).toEqual(stats.map(({ billed, paid }) => ({ billed, paid })));
    expect(best[0].paid).toBe(await text(sql`select max(paid) from (select sum(amount) as paid from payments where status = 'completed' group by patient_id) p`));
    expect(best.map((p) => Number(p.paid))).toEqual(best.map((p) => Number(p.paid)).sort((a, b) => b - a));
  });

  it.each(GRANULARITIES)("follows what was owed %s to today's total", async (granularity) => {
    const periods = await outstandingByPeriod(range, granularity, tz());
    expect(periods.map((p) => p.outstanding)).toEqual(await Promise.all(periods.map((p) => outstandingOn(p.to, tz()))));
    expect(periods.at(-1)!.outstanding).toBe((await receivables(clinic.today)).amount);
  });
});

describe("the patient report", () => {
  it("counts new and returning patients once", async () => {
    const summary = await patientSummary(range);
    expect(summary.added).toBe(Number(await text(sql`select count(*) from patients where registration_date between ${range.from} and ${range.to}`)));
    expect(summary.seen).toBe(Number(await text(sql`select count(distinct patient_id) from visits where visit_date between ${range.from} and ${range.to}`)));
    const months = await patientsByPeriod(range, "month");
    expect(months.reduce((n, p) => n + p.added, 0)).toBe(summary.added);
  });
});

describe("report exports", () => {
  it.each(REPORT_KEYS)("gives the %s report whole tables with a heading for every column", async (report) => {
    const day = addDays(clinic.today, -1);
    if (report === "closing") await closeDay(clinic.owner, day, closingSchema.parse({ openingCash: "0", countedCash: "1", notes: "Test" }), clinic.settings);
    const exported = await buildExport(report, report === "closing" ? { from: day, to: day } : range, clinic.settings, { granularity: "month", withMoney: true });
    expect(exported.slug).toMatch(new RegExp(`^${report}-\\d{4}-\\d{2}-\\d{2}`));
    const workbook = new ExcelJS.Workbook();
    for (const table of exported.tables) {
      for (const cells of [...table.rows.map((r) => r.cells), ...(table.total ? [table.total] : [])]) expect(cells, table.title).toHaveLength(table.columns.length);
      addTableSheet(workbook, table);
    }
    const read = new ExcelJS.Workbook();
    await read.xlsx.load((await workbookBytes(workbook)).buffer);
    expect(read.worksheets).toHaveLength(exported.tables.length);
    const unique = new Set(read.worksheets.map((s) => s.name.toLowerCase()));
    expect(unique.size).toBe(exported.tables.length);
    expect(Math.max(...read.worksheets.map((s) => s.name.length))).toBeLessThanOrEqual(31);
  });

  it("leaves money out of the operations report for people who may not see it", async () => {
    const kinds = (tables: ReportTable[]) => new Set(tables.flatMap((t) => t.columns.map((c) => c.kind)));
    const report = async (withMoney: boolean) => (await buildExport("operations", range, clinic.settings, { granularity: "month", withMoney })).tables;
    expect(kinds(await report(true))).toContain("money");
    expect(kinds(await report(false))).not.toContain("money");
    expect(JSON.stringify(await report(false))).not.toMatch(/revenue|Average treatment value/);
  });
});

describe("the data export", () => {
  beforeAll(async () => {
    // One of everything, so that every table has a row to write.
    const { id: patientId } = await register(clinic, { fullName: '=HYPERLINK("http://bad.example")' }, { conditions: ["Epilepsy", "Asthma"], bloodGroup: "O+" });
    await createPlan(clinic.dentist, patientId, planSchema.parse({ title: "Plan", items: [{ description: "Scaling", teeth: [], estimatedCost: "3000", phase: 1 }] }), clinic.settings);
    await createPrescription(clinic.dentist, newPrescriptionSchema.parse({ patientId, dentistId: clinic.dentist.id, issuedOn: clinic.today, items: [{ medicine: "Medicine A" }] }), clinic.today, crypto.randomUUID());
    await createFollowUp(clinic.owner, newFollowUpSchema.parse({ patientId, dueDate: clinic.today, reason: "Check", priority: "low" }), clinic.today);
    await createItem(clinic.owner, newItemSchema.parse({ name: "Gloves", category: "Disposables", unit: "box", minStock: "1", openingStock: "2" }));
    const { id: supplierId } = await saveSupplier(clinic.owner, null, supplierSchema.parse({ name: "Supplier" }));
    await createLabOrder(clinic.dentist, newLabOrderSchema.parse({ patientId, dentistId: clinic.dentist.id, supplierId, work: "Crown", teeth: ["36"], sentOn: clinic.today, dueOn: clinic.today }), clinic.today, crypto.randomUUID());
    await saveDayOff(clinic.owner, null, dayOffSchema.parse({ who: clinic.dentist.id, from: clinic.today, to: clinic.today, reason: "Leave" }), tz());
    const appointmentId = await book(clinic, patientId, { time: "15:00" });
    await changeAppointmentStatus(clinic.owner, appointmentId, "cancelled", clinic.settings, "Travelling");
  });

  const reader = async (role: "owner" | "manager" = "owner") => ({ permissions: await permissionsOf(role), timeZone: tz() });

  it.each(DATASET_KEYS)("writes every row of %s", async (key) => {
    const { bytes, rows } = await exportCsv(key, await reader());
    const [header] = new TextDecoder().decode(bytes).split("\r\n");
    expect(header.split(",")).toHaveLength(Object.keys(dataset(key).columns).length);
    const whole: Partial<Record<string, ReturnType<typeof sql>>> = { patients: sql`patients`, invoices: sql`invoices`, payments: sql`payments`, treatment_records: sql`treatment_records`, appointments: sql`appointments`, audit_log: sql`audit_logs` };
    if (whole[key]) expect(rows).toBe(Number(await text(sql`select count(*) from ${whole[key]}`)));
  });

  it("puts all tables into one workbook, and only text into text cells", async () => {
    const keys = exportableDatasets(await permissionsOf("owner"));
    expect(keys).toEqual(DATASET_KEYS);
    const { bytes, rows } = await exportWorkbook(keys, await reader(), { settings: clinic.settings, preparedBy: "Test", preparedAt: new Date() });
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(bytes.buffer);
    expect(workbook.worksheets).toHaveLength(keys.length + 1);
    // One heading row on each table sheet.
    expect(workbook.worksheets.slice(1).reduce((n, sheet) => n + sheet.rowCount - 1, 0)).toBe(rows);
    const patients = workbook.getWorksheet("Patients")!;
    const formula = patients.getColumn(2).values.find((v) => String(v).includes("HYPERLINK"));
    expect(typeof formula).toBe("string");
    // The same name must not run as a formula when the CSV is opened either.
    const csv = new TextDecoder().decode((await exportCsv("patients", await reader())).bytes);
    expect(csv).toContain(`"'=HYPERLINK(""http://bad.example"")"`);
  });

  it("offers each role only the tables it may read", async () => {
    const keys = exportableDatasets(await permissionsOf("accountant"));
    expect(keys).toEqual(expect.arrayContaining(["invoices", "payments", "expenses"]));
    expect(keys).not.toContain("medical_histories");
    expect(keys).not.toContain("treatment_records");
    expect(exportableDatasets(await permissionsOf("manager"))).not.toContain("medical_histories");
  });
});
