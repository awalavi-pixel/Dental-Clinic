import { beforeAll, describe, expect, it } from "vitest";
import { addDays, addMonths } from "@/lib/dates";
import type { Role } from "@/lib/permissions";
import { createExpense, expenseSchema } from "@/server/services/expenses";
import { createItem, newItemSchema } from "@/server/services/inventory";
import { archivePatient, listPatients, searchPatientsLite } from "@/server/services/patients";
import { createPrescription, newPrescriptionSchema } from "@/server/services/prescriptions";
import { searchEverything } from "@/server/services/search";
import { getInvoice } from "@/server/services/billing-reads";
import { bill, book, openClinic, pay, permissionsOf, register, treat, treatmentId, type Clinic } from "../support/clinic";

let clinic: Clinic;
let ayesha: { id: string; patientCode: string };
let invoiceId: string;
let numbers: { invoice: string; receipt: string; prescription: string };

beforeAll(async () => {
  clinic = await openClinic();
  ayesha = await register(clinic, {
    fullName: "Ayesha Siddiqui",
    phone: "0321-7654321",
    whatsapp: "0333-1112223",
    email: "ayesha@example.test",
    cnic: "42101-1234567-1",
    address: "House 12, Gulshan-e-Iqbal",
    guardianName: "Rashid Siddiqui",
    ageYears: "35",
    registrationDate: "2024-03-05",
    assignedDentistId: clinic.dentist.id,
  });
  await register(clinic, { fullName: "Bilal Ahmed", phone: "0345-9998887", registrationDate: "2024-04-01" });
  await register(clinic, { fullName: "100% Discount", phone: "0345-1110001", registrationDate: "2024-04-02" });
  await book(clinic, ayesha.id);
  await treat(clinic, ayesha.id, { performedOn: "2024-03-20", procedures: [{ treatmentId: await treatmentId("Root Canal Treatment"), teeth: ["36"], unitPrice: "15000" }] });
  invoiceId = await bill(clinic, ayesha.id, { items: [{ description: "Night guard", unitPrice: "8000" }] });
  const receipt = await pay(clinic, ayesha.id, invoiceId, "3000", { method: "bank_transfer", reference: "TRX-55667" });
  const prescription = await createPrescription(clinic.dentist, newPrescriptionSchema.parse({ patientId: ayesha.id, dentistId: clinic.dentist.id, issuedOn: clinic.today, items: [{ medicine: "Medicine Q" }] }), clinic.today);
  numbers = { invoice: (await getInvoice(invoiceId))!.invoiceNumber, receipt: receipt.receiptNumber, prescription: prescription.rxNumber };
  await createItem(clinic.owner, newItemSchema.parse({ name: "Impression tray", category: "Prosthetics", unit: "piece", minStock: "0", openingStock: "4", sku: "TRAY-L" }));
  await createExpense(clinic.owner, expenseSchema(clinic.today).parse({ expenseDate: clinic.today, category: "laboratory", amount: "2500", paymentMethod: "cash", description: "Crown from the lab", paidTo: "Smile Lab" }), null, "PKR");
});

const context = async (role: Role) => ({ permissions: await permissionsOf(role), today: clinic.today, timeZone: clinic.settings.timezone, currency: "PKR" });
const names = async (q: string, role: Role = "owner") => (await searchPatientsLite(q, await context(role))).map((p) => p.fullName);
const everything = async (q: string, role: Role = "owner") => searchEverything(q, await context(role));

describe("finding a patient", () => {
  it.each([
    ["part of the name, in any case", "sIDDi"],
    ["the patient ID", "ADC-000001"],
    ["the phone number", "0321-7654321"],
    ["the number without dashes", "03217654321"],
    ["the international number", "+92 321 7654321"],
    ["the last digits", "54321"],
    ["the WhatsApp number", "03331112223"],
    ["the email address", "ayesha@example"],
    ["the CNIC with dashes", "42101-1234567-1"],
    ["the CNIC without dashes", "4210112345671"],
    ["the address", "gulshan"],
    ["the guardian", "rashid"],
    ["the age", "age 35"],
    ["the month of registration", "March 2024"],
    ["the day of registration", "05/03/2024"],
    ["the treatment received", "Root Canal"],
    ["something they were charged for", "night guard"],
    ["the reference of a payment", "trx-55667"],
  ])("works by %s", async (_what, q) => {
    expect(await names(q)).toEqual(["Ayesha Siddiqui"]);
  });

  it("finds the patients of a dentist by the dentist's name, and the ones booked in a month", async () => {
    expect(await names("test dentist")).toEqual(["Ayesha Siddiqui"]);
    const month = addDays(clinic.today, 1).slice(0, 7);
    expect(await names(month)).toEqual(["Ayesha Siddiqui"]);
    expect(await names(addMonths(clinic.today, 5).slice(0, 7))).toEqual([]);
  });

  it("takes % and _ literally", async () => {
    expect(await names("100%")).toEqual(["100% Discount"]);
    expect(await names("%%")).toEqual([]);
    expect(await names("a_e")).toEqual([]);
  });

  it("finds nothing by what the person searching may not read", async () => {
    expect(await names("Root Canal", "dentist")).toEqual(["Ayesha Siddiqui"]);
    // A receptionist sees invoices but no clinical records.
    expect(await names("Root Canal", "receptionist")).toEqual([]);
    expect(await names("night guard", "receptionist")).toEqual(["Ayesha Siddiqui"]);
    const withoutMoney = { ...(await context("dentist")), permissions: (await permissionsOf("dentist")).filter((p) => p !== "billing.view") };
    expect(await searchPatientsLite("night guard", withoutMoney)).toEqual([]);
    expect((await searchEverything(numbers.invoice, withoutMoney)).results).toEqual([]);
  });

  it("finds an archived patient by the exact ID only", async () => {
    const old = await register(clinic, { fullName: "Archived Person", phone: "0312-0000001" });
    await archivePatient(clinic.owner, old.id, "Moved abroad");
    const list = async (q: string) => (await listPatients({ q }, { ...(await context("owner")), inactiveSince: "2020-01-01" })).rows.map((r) => r.fullName);
    expect(await list("Archived Person")).toEqual([]);
    expect(await list(old.patientCode.toLowerCase())).toEqual(["Archived Person"]);
    expect((await everything("Archived Person")).results).toEqual([]);
    expect((await everything(old.patientCode)).directHref).toBe(`/patients/${old.id}`);
  });
});

describe("the search box in the header", () => {
  it("shows everything about the one person it finds", async () => {
    const { results, directHref } = await everything("Ayesha");
    expect(directHref).toBeNull();
    const shown = (group: string) => results.filter((r) => r.group === group).map((r) => r.title);
    expect(shown("Patients")).toEqual(["Ayesha Siddiqui"]);
    expect(shown("Appointments")).toEqual(["Ayesha Siddiqui · upcoming"]);
    expect(shown("Visits")).toEqual(["Ayesha Siddiqui · 1 visit"]);
    expect(shown("Treatments")).toEqual(["Root Canal Treatment"]);
    expect(shown("Invoices")).toEqual([`${numbers.invoice} · Ayesha Siddiqui`]);
    expect(results.find((r) => r.group === "Invoices")?.subtitle).toBe("Outstanding PKR 5,000");
    expect(shown("Payments")).toEqual([`${numbers.receipt} · PKR 3,000`]);
    expect(shown("Prescriptions")).toEqual([`${numbers.prescription} · Ayesha Siddiqui`]);
  });

  it("goes straight to the record behind a number", async () => {
    expect((await everything(ayesha.patientCode.toLowerCase())).directHref).toBe(`/patients/${ayesha.id}`);
    expect((await everything(numbers.invoice)).directHref).toBe(`/billing/invoices/${invoiceId}`);
    expect((await everything(numbers.receipt)).directHref).toBe(`/billing/invoices/${invoiceId}`);
    expect((await everything(numbers.prescription)).directHref).toMatch(/^\/prescriptions\//);
  });

  it("covers staff, stock, expenses and dates, each only for people who may open them", async () => {
    const groups = async (q: string, role: Role = "owner") => [...new Set((await everything(q, role)).results.map((r) => r.group))];
    expect(await groups("Test Dentist")).toEqual(expect.arrayContaining(["Staff", "Patients"]));
    expect(await groups("tray-l")).toEqual(["Inventory"]);
    expect(await groups("smile lab")).toEqual(["Expenses"]);
    expect(await groups("smile lab", "receptionist")).toEqual([]);
    expect((await everything("March 2024")).results.map((r) => r.title)).toEqual(expect.arrayContaining(["Appointments · March 2024", "Registered · March 2024", "Treatments · March 2024", "Invoices · March 2024"]));
    expect((await everything("Ayesha", "accountant")).results.map((r) => r.group)).not.toContain("Treatments");
  });

  it("asks for at least two characters", async () => {
    expect(await everything(" a ")).toEqual({ query: "a", directHref: null, results: [] });
  });
});
