import { beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { collectPayment, collectPaymentSchema, createInvoice, newInvoiceSchema } from "@/server/services/billing";
import { recordSchema, recordTreatment } from "@/server/services/clinical";
import { createExpense, expenseSchema } from "@/server/services/expenses";
import { createItem, movementSchema, newItemSchema, recordMovement } from "@/server/services/inventory";
import { getInvoice } from "@/server/services/billing-reads";
import { createPrescription, newPrescriptionSchema } from "@/server/services/prescriptions";
import { bill, openClinic, refusal, register, treatmentId, value, type Clinic } from "../support/clinic";

let clinic: Clinic;
let patientId: string;

beforeAll(async () => {
  clinic = await openClinic();
  patientId = (await register(clinic)).id;
});

const rows = (table: string) => value(sql`select count(*)::int from ${sql.identifier(table)}`);

const payment = (invoiceId: string, amount: string) => {
  const input = collectPaymentSchema.parse({ patientId, allocations: [{ invoiceId, amount }], method: "cash", paidOn: clinic.today, paidTime: "00:00" });
  return (submissionId: string) => collectPayment(clinic.owner, input, clinic.settings, submissionId);
};

describe("a form that arrives twice, because the answer to the first was lost", () => {
  it("records a payment once, also when both arrive at the same moment", async () => {
    const invoiceId = await bill(clinic, patientId, { items: [{ unitPrice: "10000" }] });
    const send = payment(invoiceId, "4000");
    const number = crypto.randomUUID();
    const attempts = await Promise.allSettled([send(number), send(number), send(number)]);
    expect(attempts.filter((a) => a.status === "fulfilled")).toHaveLength(1);
    expect(await refusal(send(number))).toMatch(/already saved/);
    expect(await getInvoice(invoiceId)).toMatchObject({ amountPaid: "4000.00", balance: "6000.00" });

    await send(crypto.randomUUID()); // the patient really pays the same amount again
    expect(await getInvoice(invoiceId)).toMatchObject({ amountPaid: "8000.00", balance: "2000.00" });
  });

  it("can be corrected and sent again when it was refused", async () => {
    const invoiceId = await bill(clinic, patientId, { items: [{ unitPrice: "1000" }] });
    const number = crypto.randomUUID();
    expect(await refusal(payment(invoiceId, "1001")(number))).toMatch(/more than the balance/);
    await payment(invoiceId, "1000")(number);
    expect(await getInvoice(invoiceId)).toMatchObject({ balance: "0.00", status: "paid" });
  });

  it("makes one invoice, treatment, prescription, expense and stock movement", async () => {
    const { id: itemId } = await createItem(clinic.owner, newItemSchema.parse({ name: "Gloves", category: "Disposables", unit: "box", minStock: "1", openingStock: "5" }));
    const invoice = newInvoiceSchema.parse({ patientId, issueDate: clinic.today, payment: null, items: [{ description: "Consultation", teeth: [], quantity: 1, unitPrice: "500" }] });
    const procedure = { treatmentId: await treatmentId("Teeth Filling"), teeth: ["36"], surfaces: [], status: "completed", quantity: 1, unitPrice: "0" };
    const treatment = recordSchema.parse({ patientId, dentistId: clinic.dentist.id, performedOn: clinic.today, billing: null, followUp: null, completeVisit: true, procedures: [procedure] });
    const prescription = newPrescriptionSchema.parse({ patientId, dentistId: clinic.dentist.id, issuedOn: clinic.today, items: [{ medicine: "Medicine A" }] });
    const expense = expenseSchema(clinic.today).parse({ expenseDate: clinic.today, category: "rent", amount: "900", paymentMethod: "cash", description: "Rent" });
    const movement = movementSchema.parse({ type: "usage", quantity: "2" });

    const forms: [table: string, send: (submissionId: string) => Promise<unknown>][] = [
      ["invoices", (n) => createInvoice(clinic.owner, invoice, clinic.settings, n)],
      ["treatment_records", (n) => recordTreatment(clinic.dentist, treatment, clinic.settings, n)],
      ["prescriptions", (n) => createPrescription(clinic.dentist, prescription, clinic.today, n)],
      ["expenses", (n) => createExpense(clinic.owner, expense, null, "PKR", n)],
      ["inventory_movements", (n) => recordMovement(clinic.owner, itemId, movement, clinic.today, n)],
    ];
    for (const [table, send] of forms) {
      const before = await rows(table);
      const number = crypto.randomUUID();
      await send(number);
      expect(await refusal(send(number)), table).toMatch(/already saved/);
      expect(await rows(table), table).toBe(Number(before) + 1);
    }
    expect(await value(sql`select current_stock from inventory where id = ${itemId}`)).toBe("3.00");
  });
});
