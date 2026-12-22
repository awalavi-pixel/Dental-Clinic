import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { addDays } from "@/lib/dates";
import { collectPayment, collectPaymentSchema, invoiceEditSchema, listDiscountAuthorizers, newInvoiceSchema, updateInvoice, voidInvoice, voidPayment, type InvoiceEditFormInput } from "@/server/services/billing";
import { getInvoice, listBillableRecords, listDiscountRegister, listInvoices, listOutstanding, listPayments } from "@/server/services/billing-reads";
import { outstandingOn, receivables } from "@/server/services/finance-analytics";
import { getPatientStats } from "@/server/services/patients";
import { bill, hire, openClinic, pay, refusal, register, treat, treatmentId, value, type Clinic } from "../support/clinic";

let clinic: Clinic;
let patient: { id: string; patientCode: string };
let authorised: { discountReason: string; discountAuthorizedById: string };

beforeAll(async () => {
  clinic = await openClinic();
  patient = await register(clinic, { fullName: "Billing Patient" });
  authorised = { discountReason: "Family discount", discountAuthorizedById: clinic.owner.id };
});

const edit = (invoiceId: string, change: Omit<Partial<InvoiceEditFormInput>, "items"> & { items: Partial<InvoiceEditFormInput["items"][number]>[] }) =>
  updateInvoice(
    clinic.owner,
    invoiceId,
    invoiceEditSchema.parse({ issueDate: clinic.today, ...change, items: change.items.map((item) => ({ description: "Consultation", teeth: [], quantity: 1, ...item })) }),
    clinic.settings,
  );

describe("invoice totals", () => {
  const percent = (value: string) => ({ discountKind: "percent" as const, discountValue: value });
  const fixed = (value: string) => ({ discountKind: "fixed" as const, discountValue: value });

  it.each([
    ["one item", { items: [{ unitPrice: "15000" }] }, ["15000.00", "0.00", "0.00", "15000.00"]],
    ["quantities", { items: [{ unitPrice: "1500", quantity: 3 }, { unitPrice: "250.75", quantity: 2 }] }, ["5001.50", "0.00", "0.00", "5001.50"]],
    ["10% of 15,000 on an item", { items: [{ unitPrice: "15000", ...percent("10") }] }, ["15000.00", "1500.00", "0.00", "13500.00"]],
    ["PKR 2,000 off an item", { items: [{ unitPrice: "15000", ...fixed("2,000") }] }, ["15000.00", "2000.00", "0.00", "13000.00"]],
    ["10% of the whole invoice", { items: [{ unitPrice: "10000" }, { unitPrice: "5000" }], invoiceDiscountKind: "percent" as const, invoiceDiscountValue: "10" }, ["15000.00", "0.00", "1500.00", "13500.00"]],
    // The invoice discount applies to what is left after the item discounts: 10% of 14,000.
    ["item and invoice discounts together", { items: [{ unitPrice: "10000", ...fixed("1000") }, { unitPrice: "5000" }], invoiceDiscountKind: "percent" as const, invoiceDiscountValue: "10" }, ["15000.00", "1000.00", "1400.00", "12600.00"]],
    ["amounts that floating point gets wrong", { items: [{ unitPrice: "0.10" }, { unitPrice: "0.20" }] }, ["0.30", "0.00", "0.00", "0.30"]],
    ["half a paisa, rounded up", { items: [{ unitPrice: "0.05", ...percent("50") }] }, ["0.05", "0.03", "0.00", "0.02"]],
    ["a third of 100", { items: [{ unitPrice: "100", ...percent("33.33") }] }, ["100.00", "33.33", "0.00", "66.67"]],
    ["free treatment", { items: [{ unitPrice: "4000", ...percent("100") }] }, ["4000.00", "4000.00", "0.00", "0.00"]],
  ])("%s", async (_name, invoice, expected) => {
    const saved = await getInvoice(await bill(clinic, patient.id, { ...invoice, ...authorised }));
    expect([saved?.subtotal, saved?.itemDiscountTotal, saved?.invoiceDiscountAmount, saved?.total]).toEqual(expected);
    expect(saved?.balance).toBe(expected[3]);
    expect(saved?.status).toBe(expected[3] === "0.00" ? "paid" : "unpaid");
    // The register holds the same discounts, and the lines and the invoice discount add up to the total.
    const total = await value(sql`select coalesce(sum(line_total), 0) - ${saved!.invoiceDiscountAmount}::numeric from invoice_items where invoice_id = ${saved!.id}`);
    expect(total).toBe(expected[3]);
    expect(await value(sql`select coalesce(sum(amount), 0) = ${saved!.itemDiscountTotal}::numeric + ${saved!.invoiceDiscountAmount}::numeric from discounts where invoice_id = ${saved!.id}`)).toBe(true);
  });

  it("refuses discounts above the price, negative prices and invoices without items", () => {
    const parse = (change: object) => newInvoiceSchema.safeParse({ patientId: patient.id, issueDate: clinic.today, payment: null, items: [{ description: "X", teeth: [], quantity: 1, unitPrice: "100", ...change }] }).success;
    expect(parse({})).toBe(true);
    expect([parse({ unitPrice: "-1" }), parse({ ...fixed("100.01") }), parse({ ...percent("100.5") }), parse({ quantity: 0 }), parse({ quantity: 1.5 }), parse({ teeth: ["99"] })]).toEqual([false, false, false, false, false, false]);
    expect(newInvoiceSchema.safeParse({ patientId: patient.id, issueDate: clinic.today, payment: null, items: [] }).success).toBe(false);
  });

  it("numbers invoices one after another, also when many are made at once", async () => {
    const ids = await Promise.all(Array.from({ length: 20 }, () => bill(clinic, patient.id, { items: [{ unitPrice: "1" }] })));
    const numbers = (await Promise.all(ids.map(getInvoice))).map((i) => Number(i!.invoiceNumber.replace("INV-", ""))).sort((a, b) => a - b);
    expect(numbers.at(-1)! - numbers[0]).toBe(19);
    expect(new Set(numbers).size).toBe(20);
  });

  it("does not date an invoice in the future", async () => {
    expect(await refusal(bill(clinic, patient.id, { issueDate: addDays(clinic.today, 1), items: [{ unitPrice: "1" }] }))).toMatch(/future/);
  });
});

describe("discount authorisation", () => {
  it("needs a reason and someone who may authorise discounts", async () => {
    const receptionist = await hire(clinic.owner, "receptionist");
    const items = [{ unitPrice: "1000", discountKind: "fixed" as const, discountValue: "100" }];
    expect(await refusal(bill(clinic, patient.id, { items }))).toMatch(/reason/);
    expect(await refusal(bill(clinic, patient.id, { items, discountReason: "Regular" }))).toMatch(/who authorised/);
    expect(await refusal(bill(clinic, patient.id, { items, discountReason: "Regular", discountAuthorizedById: receptionist.id }))).toMatch(/cannot authorise/);
    expect((await listDiscountAuthorizers(clinic.settings)).map((m) => m.id)).not.toContain(receptionist.id);
  });

  it("appears in the register with its reason, authoriser and amount", async () => {
    const person = await register(clinic, { fullName: "Register Person" });
    await bill(clinic, person.id, { items: [{ description: "Scaling", unitPrice: "1000", discountKind: "percent", discountValue: "25" }], invoiceDiscountKind: "fixed", invoiceDiscountValue: "50", ...authorised });
    const { rows } = await listDiscountRegister({ from: clinic.today, to: clinic.today, page: 1 }, clinic.settings.timezone);
    const own = rows.filter((r) => r.patientId === person.id).map((r) => [r.scope, r.description, r.amount, r.reason, r.authorizedByName]);
    expect(own.sort()).toEqual([
      ["invoice", "Invoice discount", "50.00", "Family discount", "Dr. Test Owner"],
      ["item", "Scaling", "250.00", "Family discount", "Dr. Test Owner"],
    ]);
  });
});

describe("payments", () => {
  it("goes from unpaid to partly paid to paid, with a receipt each time", async () => {
    const id = await bill(clinic, patient.id, { items: [{ unitPrice: "20000" }] });
    const receipts = [];
    for (const [amount, balance, status] of [["8,000", "12000.00", "partially_paid"], ["5000.50", "6999.50", "partially_paid"], ["6999.50", "0.00", "paid"]]) {
      receipts.push((await pay(clinic, patient.id, id, amount)).receiptNumber);
      expect(await getInvoice(id)).toMatchObject({ balance, status });
    }
    expect(new Set(receipts).size).toBe(3);
    expect(receipts.every((r) => /^RCP-\d{6}$/.test(r))).toBe(true);
  });

  it("takes a payment together with the invoice", async () => {
    const id = await bill(clinic, patient.id, { items: [{ unitPrice: "3000" }], payment: { amount: "1000", method: "card", reference: "4411" } });
    const saved = await getInvoice(id);
    expect(saved).toMatchObject({ amountPaid: "1000.00", balance: "2000.00", status: "partially_paid" });
    expect(saved?.payments).toMatchObject([{ amount: "1000.00", method: "card", reference: "4411", receivedByName: "Dr. Test Owner" }]);
  });

  it("splits one amount over several invoices", async () => {
    const person = await register(clinic, { fullName: "Two Invoices" });
    const [a, b] = [await bill(clinic, person.id, { items: [{ unitPrice: "700" }] }), await bill(clinic, person.id, { items: [{ unitPrice: "900" }] })];
    const input = collectPaymentSchema.parse({ patientId: person.id, allocations: [{ invoiceId: a, amount: "700" }, { invoiceId: b, amount: "300" }], method: "bank_transfer", reference: "TRX-1", paidOn: clinic.today, paidTime: "00:00" });
    expect(await collectPayment(clinic.owner, input, clinic.settings, crypto.randomUUID())).toHaveLength(2);
    expect([(await getInvoice(a))?.status, (await getInvoice(b))?.balance]).toEqual(["paid", "600.00"]);
  });

  it("refuses more than the balance, also when two people take the last payment at the same moment", async () => {
    const id = await bill(clinic, patient.id, { items: [{ unitPrice: "1000" }] });
    expect(await refusal(pay(clinic, patient.id, id, "1000.01"))).toMatch(/more than the balance/);
    const attempts = await Promise.allSettled(Array.from({ length: 5 }, () => pay(clinic, patient.id, id, "1000")));
    expect(attempts.filter((a) => a.status === "fulfilled")).toHaveLength(1);
    expect(await getInvoice(id)).toMatchObject({ amountPaid: "1000.00", balance: "0.00", status: "paid" });
    expect(await value(sql`select sum(amount) from payments where invoice_id = ${id}`)).toBe("1000.00");
  });

  it("refuses zero, a future date, a method the clinic does not take and someone else's invoice", async () => {
    const id = await bill(clinic, patient.id, { items: [{ unitPrice: "1000" }] });
    const other = await register(clinic);
    expect(await refusal(pay(clinic, patient.id, id, "0"))).toMatch(/at least one invoice/);
    expect(await refusal(pay(clinic, patient.id, id, "10", { paidOn: addDays(clinic.today, 1) }))).toMatch(/future/);
    expect(await refusal(pay({ ...clinic, settings: { ...clinic.settings, enabledPaymentMethods: ["card"] } }, patient.id, id, "10"))).toMatch(/not enabled/);
    expect(await refusal(pay(clinic, other.id, id, "10"))).toMatch(/does not belong/);
  });

  it("keeps a voided payment on record and gives the balance back", async () => {
    const id = await bill(clinic, patient.id, { items: [{ unitPrice: "5000" }] });
    const receipt = await pay(clinic, patient.id, id, "5000");
    await voidPayment(clinic.owner, receipt.id, "Entered twice", clinic.settings);
    const saved = await getInvoice(id);
    expect(saved).toMatchObject({ amountPaid: "0.00", balance: "5000.00", status: "unpaid" });
    expect(saved?.payments).toMatchObject([{ receiptNumber: receipt.receiptNumber, amount: "5000.00", status: "void", voidReason: "Entered twice" }]);
    expect(await refusal(voidPayment(clinic.owner, receipt.id, "Again", clinic.settings))).toMatch(/already void/);
  });

  it("cannot be deleted or rewritten, even in the database", async () => {
    const id = await bill(clinic, patient.id, { items: [{ unitPrice: "100" }] });
    const { id: payment } = await pay(clinic, patient.id, id, "100");
    expect(await refusal(db.execute(sql`delete from payments where id = ${payment}`))).toMatch(/audit trail/);
    expect(await refusal(db.execute(sql`update payments set amount = 1 where id = ${payment}`))).toMatch(/cannot be changed/);
    expect(await refusal(db.execute(sql`update payments set method = 'card' where id = ${payment}`))).toMatch(/cannot be changed/);
  });
});

describe("corrections", () => {
  it("keeps the payments and works out the new balance", async () => {
    const id = await bill(clinic, patient.id, { items: [{ unitPrice: "10000", discountKind: "percent", discountValue: "10" }], ...authorised });
    const receipt = await pay(clinic, patient.id, id, "4000");
    await edit(id, { items: [{ unitPrice: "8000" }, { description: "X-Ray", unitPrice: "500" }] });
    const saved = await getInvoice(id);
    expect(saved).toMatchObject({ total: "8500.00", amountPaid: "4000.00", balance: "4500.00", status: "partially_paid", itemDiscountTotal: "0.00" });
    expect(saved?.payments.map((p) => p.receiptNumber)).toEqual([receipt.receiptNumber]);
    expect(saved?.discounts).toMatchObject([{ amount: "1000.00", supersededAt: expect.any(Date) }]);
    // The audit log holds the invoice as it was.
    expect(await value(sql`select changes->'before'->>'total' from audit_logs where entity_id = ${id} and action = 'invoice.update'`)).toBe("9000.00");
  });

  it("cannot fall below what was already paid", async () => {
    const id = await bill(clinic, patient.id, { items: [{ unitPrice: "10000" }] });
    await pay(clinic, patient.id, id, "6000");
    expect(await refusal(edit(id, { items: [{ unitPrice: "5999.99" }] }))).toMatch(/has already been paid/);
    await edit(id, { items: [{ unitPrice: "6000" }] });
    expect(await getInvoice(id)).toMatchObject({ balance: "0.00", status: "paid" });
  });

  it("voids an invoice only after its payments, and leaves it on file", async () => {
    const id = await bill(clinic, patient.id, { items: [{ unitPrice: "2000", discountKind: "fixed", discountValue: "500" }], ...authorised });
    const receipt = await pay(clinic, patient.id, id, "100");
    expect(await refusal(voidInvoice(clinic.owner, id, "Mistake", clinic.settings))).toMatch(/has payments/);
    await voidPayment(clinic.owner, receipt.id, "Mistake", clinic.settings);
    await voidInvoice(clinic.owner, id, "Wrong patient", clinic.settings);
    expect(await getInvoice(id)).toMatchObject({ status: "void", voidReason: "Wrong patient", total: "1500.00" });
    expect(await refusal(pay(clinic, patient.id, id, "1"))).toMatch(/void/);
    expect(await refusal(edit(id, { items: [{ unitPrice: "1" }] }))).toMatch(/void/);
    expect(await refusal(voidInvoice(clinic.owner, id, "Again", clinic.settings))).toMatch(/already void/);
  });

  it("bills a treatment once, and again after its invoice is void", async () => {
    const person = await register(clinic, { fullName: "Billed Once" });
    await treat(clinic, person.id, { procedures: [{ treatmentId: await treatmentId("Scaling & Polishing"), unitPrice: "3500" }] });
    const [record] = await listBillableRecords(person.id);
    expect(record).toMatchObject({ treatmentName: "Scaling & Polishing", cost: "3500.00" });
    const item = { description: record.treatmentName, treatmentRecordId: record.id, unitPrice: record.cost };
    const twice = await Promise.allSettled([bill(clinic, person.id, { items: [item] }), bill(clinic, person.id, { items: [item] })]);
    expect(twice.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await listBillableRecords(person.id)).toEqual([]);
    expect(await refusal(bill(clinic, patient.id, { items: [item] }))).toMatch(/does not belong to this patient/);
    const id = (twice.find((r) => r.status === "fulfilled") as PromiseFulfilledResult<string>).value;
    await voidInvoice(clinic.owner, id, "Redo", clinic.settings);
    expect(await listBillableRecords(person.id)).toHaveLength(1);
    await bill(clinic, person.id, { items: [item] });
  });
});

describe("the books after hundreds of changes", () => {
  it("always agree with a separate ledger kept in whole paisa", async () => {
    // A repeatable sequence of invoices, payments, corrections and voids, checked after every step.
    let seed = 20261222;
    const random = (below: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return Math.floor((seed / 2147483648) * below);
    };
    const rupees = (paisa: number) => `${Math.floor(paisa / 100)}.${String(paisa % 100).padStart(2, "0")}`;
    const people = await Promise.all(Array.from({ length: 4 }, (_, i) => register(clinic, { fullName: `Ledger ${i}` })));
    const before = Math.round(Number((await receivables(clinic.today)).amount) * 100);
    type Entry = { id: string; patientId: string; total: number; payments: { id: string; amount: number }[]; void: boolean };
    const ledger: Entry[] = [];
    const paid = (e: Entry) => e.payments.reduce((sum, p) => sum + p.amount, 0);

    for (let step = 0; step < 200; step++) {
      const open = ledger.filter((e) => !e.void);
      const entry = open[random(open.length)];
      const action = random(10);
      if (!entry || action < 3) {
        const patientId = people[random(people.length)].id;
        const [price, quantity, off] = [1 + random(2_000_000), 1 + random(3), random(101)];
        const discount = Math.floor((price * quantity * off + 50) / 100);
        const id = await bill(clinic, patientId, { items: [{ unitPrice: rupees(price), quantity, ...(off && { discountKind: "percent", discountValue: String(off) }) }], ...authorised });
        ledger.push({ id, patientId, total: price * quantity - discount, payments: [], void: false });
      } else if (action < 7) {
        const balance = entry.total - paid(entry);
        if (!balance) continue;
        const amount = random(3) ? 1 + random(balance) : balance;
        const { id } = await pay(clinic, entry.patientId, entry.id, rupees(amount));
        entry.payments.push({ id, amount });
      } else if (action === 7 && entry.payments.length) {
        const [voided] = entry.payments.splice(random(entry.payments.length), 1);
        await voidPayment(clinic.owner, voided.id, "Test", clinic.settings);
      } else if (action === 8) {
        const total = paid(entry) + random(500_000);
        await edit(entry.id, { items: [{ unitPrice: rupees(total) }] });
        entry.total = total;
      } else if (action === 9 && !entry.payments.length) {
        await voidInvoice(clinic.owner, entry.id, "Test", clinic.settings);
        entry.void = true;
      }
    }

    const live = ledger.filter((e) => !e.void);
    const owed = (entries: Entry[]) => entries.reduce((sum, e) => sum + e.total - paid(e), 0);
    expect(live.length).toBeGreaterThan(20);
    for (const e of live) {
      const saved = await getInvoice(e.id);
      const status = paid(e) === e.total ? "paid" : paid(e) ? "partially_paid" : "unpaid";
      expect(saved).toMatchObject({ total: rupees(e.total), amountPaid: rupees(paid(e)), balance: rupees(e.total - paid(e)), status });
    }
    for (const person of people) {
      const own = live.filter((e) => e.patientId === person.id);
      expect(await getPatientStats(person.id)).toMatchObject({ outstanding: rupees(owed(own)), paid: rupees(own.reduce((sum, e) => sum + paid(e), 0)) });
    }
    expect((await receivables(clinic.today)).amount).toBe(rupees(before + owed(live)));
    expect(await outstandingOn(clinic.today, clinic.settings.timezone)).toBe(rupees(before + owed(live)));
    expect((await listOutstanding({ page: 1 }, clinic.today)).summary.balance).toBe(rupees(before + owed(live)));
  });
});

describe("lists", () => {
  it("filters invoices and adds up what it shows", async () => {
    const person = await register(clinic, { fullName: "Filter Person", phone: "0345-7770001" });
    const old = addDays(clinic.today, -40);
    const paidId = await bill(clinic, person.id, { items: [{ unitPrice: "100" }], issueDate: old });
    await pay(clinic, person.id, paidId, "100");
    await bill(clinic, person.id, { items: [{ unitPrice: "250" }], issueDate: old, dueDate: addDays(old, 7) });
    await bill(clinic, person.id, { items: [{ unitPrice: "400" }] });
    const list = async (filters: object) => (await listInvoices({ q: "Filter Person", page: 1, ...filters }, clinic.today)).summary;
    expect(await list({})).toMatchObject({ count: 3, billed: "750.00", paid: "100.00", outstanding: "650.00" });
    expect(await list({ status: "overdue" })).toMatchObject({ count: 1, outstanding: "250.00" });
    expect(await list({ status: "paid" })).toMatchObject({ count: 1, billed: "100.00" });
    expect(await list({ from: clinic.today, to: clinic.today })).toMatchObject({ count: 1, billed: "400.00" });
    expect(await list({ q: "03457770001" })).toMatchObject({ count: 3 });
    const [debtor] = (await listOutstanding({ q: "Filter Person", page: 1 }, clinic.today)).rows;
    expect(debtor).toMatchObject({ balance: "650.00", current: "400.00", days31to60: "250.00", over90: "0" });
  });

  it("finds a receipt of any age, by its number, its invoice or the patient", async () => {
    const person = await register(clinic, { fullName: "Receipt Person", phone: "0345-7770002" });
    const paidOn = addDays(clinic.today, -90);
    const invoiceId = await bill(clinic, person.id, { items: [{ unitPrice: "300" }], issueDate: paidOn });
    const { receiptNumber } = await pay(clinic, person.id, invoiceId, "300", { paidOn, paidTime: "23:30" });
    const { invoiceNumber } = (await getInvoice(invoiceId))!;
    const found = async (filters: object) => (await listPayments({ page: 1, ...filters }, clinic.settings.timezone)).rows.map((p) => p.receiptNumber);
    for (const q of [receiptNumber, invoiceNumber, "Receipt Person", "03457770002"]) expect(await found({ q })).toEqual([receiptNumber]);
    // Half past eleven at night in Karachi still belongs to that day.
    expect(await found({ q: receiptNumber, from: paidOn, to: paidOn })).toEqual([receiptNumber]);
    expect(await found({ q: receiptNumber, from: addDays(paidOn, 1) })).toEqual([]);
    expect(await found({ q: receiptNumber, to: addDays(paidOn, -1) })).toEqual([]);
  });
});
