import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { addDays, addMonths } from "@/lib/dates";
import { db } from "@/lib/db";
import { treatments } from "@/lib/db/schema";
import type { Role } from "@/lib/permissions";
import { createExpense, expenseSchema } from "@/server/services/expenses";
import { createItem, newItemSchema } from "@/server/services/inventory";
import { archivePatient, listPatients, searchPatientsLite } from "@/server/services/patients";
import { createPrescription, newPrescriptionSchema } from "@/server/services/prescriptions";
import { searchEverything } from "@/server/services/search";
import { getInvoice } from "@/server/services/billing-reads";
import { bill, book, openClinic, pay, readerIn, register, treat, treatmentId, type Clinic } from "../support/clinic";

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
  await register(clinic, { fullName: "Bilal Ahmed", phone: "0345-9998887", registrationDate: "2024-04-01", assignedDentistId: "" });
  await register(clinic, { fullName: "100% Discount", phone: "0345-1110001", registrationDate: "2024-04-02", assignedDentistId: "" });
  await book(clinic, ayesha.id);
  await treat(clinic, ayesha.id, { performedOn: "2024-03-20", procedures: [{ treatmentId: await treatmentId("Root Canal Treatment"), teeth: ["36"], unitPrice: "15000" }] });
  invoiceId = await bill(clinic, ayesha.id, { items: [{ description: "Night guard", unitPrice: "8000" }] });
  const receipt = await pay(clinic, ayesha.id, invoiceId, "3000", { method: "bank_transfer", reference: "TRX-55667" });
  const prescription = await createPrescription(clinic.dentist, newPrescriptionSchema.parse({ patientId: ayesha.id, dentistId: clinic.dentist.id, issuedOn: clinic.today, items: [{ medicine: "Medicine Q" }] }), clinic.today, crypto.randomUUID());
  numbers = { invoice: (await getInvoice(invoiceId))!.invoiceNumber, receipt: receipt.receiptNumber, prescription: prescription.rxNumber };
  await createItem(clinic.owner, newItemSchema.parse({ name: "Impression tray", category: "Prosthetics", unit: "piece", minStock: "0", openingStock: "4", sku: "TRAY-L" }));
  await createExpense(clinic.owner, expenseSchema(clinic.today).parse({ expenseDate: clinic.today, category: "laboratory", amount: "2500", paymentMethod: "cash", description: "Crown from the lab", paidTo: "Smile Lab" }), null, "PKR", crypto.randomUUID());
});

const context = async (role: Role) => ({ ...(await readerIn(clinic, role)), today: clinic.today, timeZone: clinic.settings.timezone, currency: "PKR" });
const names = async (q: string, role: Role = "owner") => (await searchPatientsLite(q, await context(role))).map((p) => p.fullName);
const everything = async (q: string, role: Role = "owner") => searchEverything(q, await context(role));
/** Where Enter goes after typing a whole number. */
const exact = async (q: string) => (await everything(q)).slice(0, 1).find((r) => r.isExact)?.href;

describe("finding a patient", () => {
  it.each([
    ["part of the name, in any case", "sIDDi"],
    ["the names in another order", "siddiqui ayesha"],
    ["a name and the area", "ayesha gulshan"],
    ["a name and part of the number", "ayesha 0321-765"],
    ["the number with other spaces", "0321 76 54 321"],
    ["a name spelled a little differently", "Aysha Siddiqi"],
    ["a name that sounds the same", "Aisha"],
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

  it("means the patients with a name rather than the patients of a dentist with that name", async () => {
    expect(await names("Dr. Test Dentist")).toEqual(["Ayesha Siddiqui"]);
    await register(clinic, { fullName: "Dentist Khan", phone: "0345-1110009" });
    expect(await names("dentist")).toEqual(["Dentist Khan"]);
    // The dentist's patients are one click away.
    expect((await everything("dentist")).map((r) => r.title)).toContain("Patients of Dr. Test Dentist");
  });

  it("puts the closest name first and does not guess when the name exists", async () => {
    await register(clinic, { fullName: "Bilal Ahmad", phone: "0345-1110010", address: "Ahmed Road" });
    expect(await names("bilal ahmed")).toEqual(["Bilal Ahmed", "Bilal Ahmad"]);
    expect(await names("Bilal Ahmad")).toEqual(["Bilal Ahmad"]);
    expect(await names("Zubaida")).toEqual([]);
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
    const dentist = await context("dentist");
    const withoutMoney = { ...dentist, permissions: dentist.permissions.filter((p) => p !== "billing.view") };
    expect(await searchPatientsLite("night guard", withoutMoney)).toEqual([]);
    expect(await searchEverything(numbers.invoice, withoutMoney)).toEqual([]);
  });

  it("finds an archived patient by the exact ID only", async () => {
    const old = await register(clinic, { fullName: "Archived Person", phone: "0312-0000001" });
    await archivePatient(clinic.owner, old.id, "Moved abroad");
    const list = async (q: string) => (await listPatients({ q }, { ...(await context("owner")), inactiveSince: "2020-01-01" })).rows.map((r) => r.fullName);
    expect(await list("Archived Person")).toEqual([]);
    expect(await list(old.patientCode.toLowerCase())).toEqual(["Archived Person"]);
    expect(await everything("Archived Person")).toEqual([]);
    expect(await exact(old.patientCode)).toBe(`/patients/${old.id}`);
  });
});

describe("the search box in the header", () => {
  it("shows everything about the one person it finds", async () => {
    const results = await everything("Ayesha");
    expect(results.some((r) => r.isExact)).toBe(false);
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
    expect(await exact(ayesha.patientCode.toLowerCase())).toBe(`/patients/${ayesha.id}`);
    expect(await exact(numbers.invoice)).toBe(`/billing/invoices/${invoiceId}`);
    expect(await exact(numbers.receipt)).toBe(`/billing/invoices/${invoiceId}`);
    expect(await exact(numbers.prescription)).toMatch(/^\/prescriptions\//);
  });

  it("covers staff, stock, expenses and dates, each only for people who may open them", async () => {
    const groups = async (q: string, role: Role = "owner") => [...new Set((await everything(q, role)).map((r) => r.group))];
    expect(await groups("Test Dentist")).toEqual(expect.arrayContaining(["Staff", "Patients"]));
    expect(await groups("tray-l")).toEqual(["Inventory"]);
    expect(await groups("smile lab")).toEqual(["Expenses"]);
    expect(await groups("smile lab", "receptionist")).toEqual([]);
    expect((await everything("March 2024")).map((r) => r.title)).toEqual(expect.arrayContaining(["Appointments · March 2024", "Registered · March 2024", "Treatments · March 2024", "Invoices · March 2024"]));
    expect((await everything("Ayesha", "accountant")).map((r) => r.group)).not.toContain("Treatments");
  });

  it("tells the front desk what a treatment costs", async () => {
    await db.update(treatments).set({ standardPrice: "15000" }).where(eq(treatments.name, "Root Canal Treatment"));
    const prices = async (q: string, role?: Role) => (await everything(q, role)).filter((r) => r.group === "Price list");
    expect(await prices("canal root", "receptionist")).toMatchObject([{ title: "Root Canal Treatment", subtitle: "PKR 15,000", href: "/treatments/catalogue" }]);
    expect(await prices("dentures")).toMatchObject([{ subtitle: "No standard price set" }]);
  });

  it("asks for at least two characters", async () => {
    expect(await everything(" a ")).toEqual([]);
  });
});
