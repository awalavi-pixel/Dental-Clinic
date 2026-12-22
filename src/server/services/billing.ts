import { and, eq, inArray, isNull, ne } from "drizzle-orm";
import { z } from "zod";
import { db, type DbOrTx, type Transaction } from "@/lib/db";
import { discounts, invoiceItems, invoices, payments, staff, treatmentRecords, treatments, visits } from "@/lib/db/schema";
import { UserError } from "@/lib/action-result";
import { PAYMENT_METHODS, type PaymentMethod } from "@/lib/billing";
import { formatDateTime, today as todayIn, zonedToUtc } from "@/lib/dates";
import { calculateInvoice, formatMoney, money, paymentState, toDb, type DiscountInput, type InvoiceCalculation } from "@/lib/money";
import { permissionsForRole } from "@/lib/permissions";
import { paymentMethodLabels } from "@/lib/labels";
import { isTooth, sortTeeth } from "@/lib/teeth";
import {
  amount,
  optionalAmount,
  optionalDate,
  optionalDiscountKind,
  optionalText,
  optionalUuid,
  refineLineDiscount,
  requiredDate,
  requiredText,
  requiredTime,
  uuid,
} from "@/lib/validation";
import { audit, type Actor } from "./audit";
import { requireActivePatient } from "./patients";
import { requireDentist } from "./staff";
import type { ClinicSettings } from "./settings";
import { claimSubmission } from "./submissions";

/* -------------------------------------------------------------- validation */

const invoiceLineSchema = z
  .object({
    treatmentId: optionalUuid(),
    treatmentRecordId: optionalUuid(),
    description: requiredText(300, "Describe the item"),
    teeth: z.array(z.string().refine(isTooth, "Unknown tooth")).max(32),
    quantity: z.coerce.number().int("Enter a whole number").min(1, "At least 1").max(999, "At most 999"),
    unitPrice: amount("Enter the price"),
    discountKind: optionalDiscountKind(),
    discountValue: optionalAmount(),
  })
  .superRefine(refineLineDiscount);

const invoiceContentShape = {
  dentistId: optionalUuid(),
  issueDate: requiredDate(),
  dueDate: optionalDate(),
  notes: optionalText(1000),
  items: z.array(invoiceLineSchema).min(1, "Add at least one item").max(50, "At most 50 items"),
  invoiceDiscountKind: optionalDiscountKind(),
  invoiceDiscountValue: optionalAmount(),
  discountReason: optionalText(300),
  discountAuthorizedById: optionalUuid(),
};

type InvoiceContent = z.infer<z.ZodObject<typeof invoiceContentShape>>;

function refineInvoiceContent(v: InvoiceContent, ctx: z.core.$RefinementCtx<InvoiceContent>) {
  if (v.invoiceDiscountKind && !v.invoiceDiscountValue) ctx.addIssue({ code: "custom", path: ["invoiceDiscountValue"], message: "Enter the discount" });
  if (v.invoiceDiscountKind === "percent" && v.invoiceDiscountValue && money(v.invoiceDiscountValue).greaterThan(100)) {
    ctx.addIssue({ code: "custom", path: ["invoiceDiscountValue"], message: "At most 100%" });
  }
  if (v.dueDate && v.dueDate < v.issueDate) ctx.addIssue({ code: "custom", path: ["dueDate"], message: "Before the invoice date" });
}

/** Correcting an existing invoice: everything but the patient and visit can change. */
export const invoiceEditSchema = z.object(invoiceContentShape).superRefine(refineInvoiceContent);
export type InvoiceEditInput = z.infer<typeof invoiceEditSchema>;
export type InvoiceEditFormInput = z.input<typeof invoiceEditSchema>;

export const newInvoiceSchema = z
  .object({
    ...invoiceContentShape,
    patientId: uuid("Select the patient"),
    visitId: optionalUuid(),
    payment: z.object({ amount: optionalAmount(), method: z.enum(PAYMENT_METHODS), reference: optionalText(100) }).nullable(),
  })
  .superRefine(refineInvoiceContent);
export type NewInvoiceInput = z.infer<typeof newInvoiceSchema>;
export type InvoiceFormInput = z.input<typeof newInvoiceSchema>;

export const collectPaymentSchema = z.object({
  patientId: uuid(),
  allocations: z.array(z.object({ invoiceId: uuid(), amount: optionalAmount() })).min(1, "Select an invoice").max(50),
  method: z.enum(PAYMENT_METHODS),
  reference: optionalText(100),
  paidOn: requiredDate(),
  paidTime: requiredTime(),
  notes: optionalText(500),
});
export type CollectPaymentInput = z.infer<typeof collectPaymentSchema>;
export type CollectPaymentFormInput = z.input<typeof collectPaymentSchema>;

export const voidReasonSchema = requiredText(300, "Give the reason");

/* --------------------------------------------------------------- discounts */

/** Active staff who may authorise discounts: the owner and every role granted discounts.authorize. */
export async function listDiscountAuthorizers(settings: ClinicSettings, conn: DbOrTx = db) {
  const members = await conn
    .select({ id: staff.id, fullName: staff.fullName, role: staff.role })
    .from(staff)
    .where(and(isNull(staff.deletedAt), ne(staff.employmentStatus, "inactive")))
    .orderBy(staff.fullName);
  return members.filter((m) => permissionsForRole(m.role, settings.rolePermissions).has("discounts.authorize")).map(({ id, fullName }) => ({ id, fullName }));
}

/** A discount of zero is no discount. */
export function normalizeDiscount(kind: "percent" | "fixed" | null, value: string | null): DiscountInput {
  if (!kind || !value || money(value).isZero()) return null;
  return { kind, value };
}

/* ---------------------------------------------------------------- invoices */

export type InvoiceLineDraft = {
  treatmentId: string | null;
  treatmentRecordId: string | null;
  description: string;
  toothNumbers: string[];
  quantity: number;
  unitPrice: string;
  discount: DiscountInput;
};

export type InvoiceDraft = {
  patientId: string;
  visitId: string | null;
  dentistId: string | null;
  issueDate: string;
  dueDate: string | null;
  notes: string | null;
  lines: InvoiceLineDraft[];
  invoiceDiscount: DiscountInput;
  discountReason: string | null;
  discountAuthorizedById: string | null;
};

export function calculateDraft(draft: Pick<InvoiceDraft, "lines" | "invoiceDiscount">): InvoiceCalculation {
  try {
    return calculateInvoice(
      draft.lines.map((l) => ({ quantity: l.quantity, unitPrice: l.unitPrice, discount: l.discount })),
      draft.invoiceDiscount,
    );
  } catch (error) {
    throw new UserError((error as Error).message);
  }
}

function draftFromContent(content: InvoiceContent, target: { patientId: string; visitId: string | null }): InvoiceDraft {
  return {
    ...target,
    dentistId: content.dentistId,
    issueDate: content.issueDate,
    dueDate: content.dueDate,
    notes: content.notes,
    lines: content.items.map((item) => ({
      treatmentId: item.treatmentId,
      treatmentRecordId: item.treatmentRecordId,
      description: item.description,
      toothNumbers: sortTeeth(item.teeth),
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      discount: normalizeDiscount(item.discountKind, item.discountValue),
    })),
    invoiceDiscount: normalizeDiscount(content.invoiceDiscountKind, content.invoiceDiscountValue),
    discountReason: content.discountReason,
    discountAuthorizedById: content.discountAuthorizedById,
  };
}

/** Every discount needs a reason and someone allowed to authorise it; returns the authoriser's name. */
async function checkDiscountAuthorization(tx: Transaction, draft: InvoiceDraft, calc: InvoiceCalculation, settings: ClinicSettings): Promise<string | null> {
  if (!calc.discountTotal.greaterThan(0)) return null;
  if (!draft.discountReason) throw new UserError("Give a reason for the discount.", "discountReason");
  if (!draft.discountAuthorizedById) throw new UserError("Select who authorised the discount.", "discountAuthorizedById");
  const authorizer = (await listDiscountAuthorizers(settings, tx)).find((m) => m.id === draft.discountAuthorizedById);
  if (!authorizer) throw new UserError("The selected person cannot authorise discounts.", "discountAuthorizedById");
  return authorizer.fullName;
}

/**
 * Treatment records on an invoice must belong to the patient and must not already be billed on
 * another invoice that is not void. The records are locked so two invoices cannot bill them at once.
 */
async function checkLineReferences(tx: Transaction, patientId: string, lines: InvoiceLineDraft[], invoiceId: string | null) {
  const recordIds = lines.map((l) => l.treatmentRecordId).filter((id): id is string => !!id);
  if (new Set(recordIds).size !== recordIds.length) throw new UserError("The same treatment appears twice on the invoice.");
  if (recordIds.length) {
    const records = await tx
      .select({ id: treatmentRecords.id, patientId: treatmentRecords.patientId })
      .from(treatmentRecords)
      .where(inArray(treatmentRecords.id, recordIds))
      .for("update");
    if (records.length !== recordIds.length || records.some((r) => r.patientId !== patientId)) {
      throw new UserError("A treatment on the invoice does not belong to this patient.");
    }
    const [billed] = await tx
      .select({ number: invoices.invoiceNumber })
      .from(invoiceItems)
      .innerJoin(invoices, eq(invoices.id, invoiceItems.invoiceId))
      .where(and(inArray(invoiceItems.treatmentRecordId, recordIds), ne(invoices.status, "void"), invoiceId ? ne(invoices.id, invoiceId) : undefined))
      .limit(1);
    if (billed) throw new UserError(`A treatment on this invoice is already billed on ${billed.number}.`);
  }
  const treatmentIds = [...new Set(lines.map((l) => l.treatmentId).filter((id): id is string => !!id))];
  if (treatmentIds.length) {
    const found = await tx.select({ id: treatments.id }).from(treatments).where(inArray(treatments.id, treatmentIds));
    if (found.length !== treatmentIds.length) throw new UserError("A treatment on the invoice was not found in the catalogue.");
  }
}

function totalsColumns(draft: InvoiceDraft, calc: InvoiceCalculation) {
  return {
    subtotal: toDb(calc.subtotal),
    itemDiscountTotal: toDb(calc.itemDiscountTotal),
    invoiceDiscountKind: draft.invoiceDiscount?.kind ?? null,
    invoiceDiscountValue: draft.invoiceDiscount ? toDb(money(draft.invoiceDiscount.value)) : null,
    invoiceDiscountAmount: toDb(calc.invoiceDiscountAmount),
    total: toDb(calc.total),
  };
}

/** Writes the items of an invoice and its entries in the discounts register. */
async function insertLines(tx: Transaction, actor: Actor, invoiceId: string, draft: InvoiceDraft, calc: InvoiceCalculation) {
  const items = await tx
    .insert(invoiceItems)
    .values(
      draft.lines.map((line, i) => ({
        invoiceId,
        treatmentId: line.treatmentId,
        treatmentRecordId: line.treatmentRecordId,
        description: line.description,
        toothNumbers: line.toothNumbers,
        quantity: line.quantity,
        unitPrice: toDb(money(line.unitPrice)),
        discountKind: line.discount?.kind ?? null,
        discountValue: line.discount ? toDb(money(line.discount.value)) : null,
        discountAmount: toDb(calc.lines[i].discount),
        lineTotal: toDb(calc.lines[i].net),
        sortOrder: i,
      })),
    )
    .returning({ id: invoiceItems.id, sortOrder: invoiceItems.sortOrder });
  const itemIdAt = new Map(items.map((item) => [item.sortOrder, item.id]));

  const register: (typeof discounts.$inferInsert)[] = [];
  draft.lines.forEach((line, i) => {
    if (!line.discount || calc.lines[i].discount.isZero()) return;
    register.push({
      invoiceId,
      invoiceItemId: itemIdAt.get(i),
      patientId: draft.patientId,
      scope: "item",
      kind: line.discount.kind,
      value: toDb(money(line.discount.value)),
      amount: toDb(calc.lines[i].discount),
      description: line.description,
      reason: draft.discountReason!,
      authorizedById: draft.discountAuthorizedById!,
      createdById: actor.id,
    });
  });
  if (draft.invoiceDiscount && calc.invoiceDiscountAmount.greaterThan(0)) {
    register.push({
      invoiceId,
      patientId: draft.patientId,
      scope: "invoice",
      kind: draft.invoiceDiscount.kind,
      value: toDb(money(draft.invoiceDiscount.value)),
      amount: toDb(calc.invoiceDiscountAmount),
      description: "Invoice discount",
      reason: draft.discountReason!,
      authorizedById: draft.discountAuthorizedById!,
      createdById: actor.id,
    });
  }
  if (register.length) await tx.insert(discounts).values(register);
}

function checkDates(draft: Pick<InvoiceDraft, "issueDate">, settings: ClinicSettings) {
  if (draft.issueDate > todayIn(settings.timezone)) throw new UserError("An invoice cannot be dated in the future.", "issueDate");
}

/**
 * Creates an invoice inside the caller's transaction. Every discount needs a reason and an authoriser
 * and is also written to the discounts register; the invoice number is assigned by the database.
 */
export async function insertInvoice(
  tx: Transaction,
  actor: Actor,
  draft: InvoiceDraft,
  settings: ClinicSettings,
): Promise<{ id: string; invoiceNumber: string; total: string }> {
  const patient = await requireActivePatient(tx, draft.patientId);
  checkDates(draft, settings);
  if (draft.dentistId) await requireDentist(tx, draft.dentistId);
  await checkLineReferences(tx, draft.patientId, draft.lines, null);
  const calc = calculateDraft(draft);
  const authorizer = await checkDiscountAuthorization(tx, draft, calc, settings);
  const state = paymentState(calc.total, 0);
  const [invoice] = await tx
    .insert(invoices)
    .values({
      patientId: draft.patientId,
      visitId: draft.visitId,
      dentistId: draft.dentistId,
      issueDate: draft.issueDate,
      dueDate: draft.dueDate,
      notes: draft.notes,
      ...totalsColumns(draft, calc),
      amountPaid: "0.00",
      balance: toDb(state.balance),
      status: state.status,
      createdById: actor.id,
    })
    .returning({ id: invoices.id, invoiceNumber: invoices.invoiceNumber });
  await insertLines(tx, actor, invoice.id, draft, calc);

  const currency = settings.currency;
  await audit(tx, actor, {
    action: "invoice.create",
    entityType: "invoice",
    entityId: invoice.id,
    patientId: draft.patientId,
    summary:
      `Created invoice ${invoice.invoiceNumber} for ${patient.name} (${patient.code}): ${formatMoney(calc.total, currency)}` +
      (authorizer ? ` after a discount of ${formatMoney(calc.discountTotal, currency)} authorised by ${authorizer} (${draft.discountReason})` : ""),
    changes: {
      subtotal: toDb(calc.subtotal),
      discountTotal: toDb(calc.discountTotal),
      total: toDb(calc.total),
      items: draft.lines.map((l) => ({ description: l.description, quantity: l.quantity, unitPrice: l.unitPrice, teeth: l.toothNumbers })),
    },
  });
  return { id: invoice.id, invoiceNumber: invoice.invoiceNumber, total: toDb(calc.total) };
}

/** A new invoice from the billing screen, optionally with a payment received at the counter. */
export async function createInvoice(actor: Actor, input: NewInvoiceInput, settings: ClinicSettings, submissionId: string): Promise<{ id: string }> {
  return db.transaction(async (tx) => {
    await claimSubmission(tx, submissionId);
    if (input.visitId) {
      const [visit] = await tx.select({ patientId: visits.patientId }).from(visits).where(eq(visits.id, input.visitId));
      if (!visit || visit.patientId !== input.patientId) throw new UserError("The visit was not found for this patient.");
    }
    const invoice = await insertInvoice(tx, actor, draftFromContent(input, { patientId: input.patientId, visitId: input.visitId }), settings);
    if (input.payment?.amount && money(input.payment.amount).greaterThan(0)) {
      await insertPayment(
        tx,
        actor,
        { invoiceId: invoice.id, amount: input.payment.amount, method: input.payment.method, reference: input.payment.reference, paidAt: new Date(), notes: null },
        settings,
      );
    }
    return { id: invoice.id };
  });
}

/**
 * Corrects an invoice in place. Payments already received stay attached and are never touched: the
 * corrected total cannot fall below them. Replaced discounts are kept in the register as superseded,
 * and the audit log stores the invoice as it was before the correction.
 */
export async function updateInvoice(actor: Actor, invoiceId: string, input: InvoiceEditInput, settings: ClinicSettings): Promise<void> {
  await db.transaction(async (tx) => {
    const [current] = await tx.select().from(invoices).where(eq(invoices.id, invoiceId)).for("update");
    if (!current) throw new UserError("Invoice not found.");
    if (current.status === "void") throw new UserError("A void invoice cannot be changed.");
    const patient = await requireActivePatient(tx, current.patientId);
    const draft = draftFromContent(input, { patientId: current.patientId, visitId: current.visitId });
    checkDates(draft, settings);
    if (draft.dentistId) await requireDentist(tx, draft.dentistId);
    await checkLineReferences(tx, current.patientId, draft.lines, invoiceId);
    const calc = calculateDraft(draft);
    const currency = settings.currency;
    if (calc.total.lessThan(current.amountPaid)) {
      throw new UserError(
        `${formatMoney(current.amountPaid, currency)} has already been paid on this invoice, more than the corrected total of ${formatMoney(calc.total, currency)}. Void a payment first.`,
      );
    }
    const authorizer = await checkDiscountAuthorization(tx, draft, calc, settings);

    const before = await tx
      .select({ description: invoiceItems.description, quantity: invoiceItems.quantity, unitPrice: invoiceItems.unitPrice, discountAmount: invoiceItems.discountAmount, lineTotal: invoiceItems.lineTotal })
      .from(invoiceItems)
      .where(eq(invoiceItems.invoiceId, invoiceId))
      .orderBy(invoiceItems.sortOrder);
    await tx.update(discounts).set({ supersededAt: new Date() }).where(and(eq(discounts.invoiceId, invoiceId), isNull(discounts.supersededAt)));
    await tx.delete(invoiceItems).where(eq(invoiceItems.invoiceId, invoiceId));
    await insertLines(tx, actor, invoiceId, draft, calc);
    const state = paymentState(calc.total, current.amountPaid);
    await tx
      .update(invoices)
      .set({
        dentistId: draft.dentistId,
        issueDate: draft.issueDate,
        dueDate: draft.dueDate,
        notes: draft.notes,
        ...totalsColumns(draft, calc),
        balance: toDb(state.balance),
        status: state.status,
      })
      .where(eq(invoices.id, invoiceId));

    await audit(tx, actor, {
      action: "invoice.update",
      entityType: "invoice",
      entityId: invoiceId,
      patientId: current.patientId,
      summary:
        `Corrected invoice ${current.invoiceNumber} for ${patient.name} (${patient.code}): total ${formatMoney(current.total, currency)} → ${formatMoney(calc.total, currency)}` +
        (authorizer ? `, discount of ${formatMoney(calc.discountTotal, currency)} authorised by ${authorizer} (${draft.discountReason})` : ""),
      changes: {
        before: { issueDate: current.issueDate, subtotal: current.subtotal, total: current.total, items: before },
        after: {
          issueDate: draft.issueDate,
          subtotal: toDb(calc.subtotal),
          total: toDb(calc.total),
          items: draft.lines.map((l, i) => ({ description: l.description, quantity: l.quantity, unitPrice: l.unitPrice, discountAmount: toDb(calc.lines[i].discount), lineTotal: toDb(calc.lines[i].net) })),
        },
      },
    });
  });
}

/** Voids an invoice that has no payments; it stays on file with the reason, and its treatments can be billed again. */
export async function voidInvoice(actor: Actor, invoiceId: string, reason: string, settings: ClinicSettings): Promise<void> {
  await db.transaction(async (tx) => {
    const [invoice] = await tx.select().from(invoices).where(eq(invoices.id, invoiceId)).for("update");
    if (!invoice) throw new UserError("Invoice not found.");
    if (invoice.status === "void") throw new UserError("This invoice is already void.");
    if (money(invoice.amountPaid).greaterThan(0)) {
      throw new UserError("This invoice has payments. Void each payment first (they stay on record), then void the invoice.");
    }
    const now = new Date();
    await tx.update(invoices).set({ status: "void", voidedAt: now, voidedById: actor.id, voidReason: reason }).where(eq(invoices.id, invoiceId));
    await tx.update(discounts).set({ supersededAt: now }).where(and(eq(discounts.invoiceId, invoiceId), isNull(discounts.supersededAt)));
    await audit(tx, actor, {
      action: "invoice.void",
      entityType: "invoice",
      entityId: invoiceId,
      patientId: invoice.patientId,
      summary: `Voided invoice ${invoice.invoiceNumber} of ${formatMoney(invoice.total, settings.currency)} — ${reason}`,
      changes: { status: { from: invoice.status, to: "void" }, reason },
    });
  });
}

/* ---------------------------------------------------------------- payments */

export type PaymentDraft = {
  invoiceId: string;
  amount: string;
  method: PaymentMethod;
  reference: string | null;
  paidAt: Date;
  notes: string | null;
};

/**
 * Records a payment against an invoice inside the caller's transaction. The invoice row is locked so
 * concurrent payments cannot overpay it; payments are never edited or deleted afterwards (only voided).
 */
export async function insertPayment(tx: Transaction, actor: Actor, draft: PaymentDraft, settings: ClinicSettings): Promise<{ id: string; receiptNumber: string }> {
  if (!settings.enabledPaymentMethods.includes(draft.method)) throw new UserError("This payment method is not enabled in Settings.", "method");
  const amount = money(draft.amount);
  if (!amount.greaterThan(0)) throw new UserError("Enter an amount above zero.");
  if (draft.paidAt > new Date()) throw new UserError("A payment cannot be dated in the future.", "paidOn");
  const [invoice] = await tx.select().from(invoices).where(eq(invoices.id, draft.invoiceId)).for("update");
  if (!invoice) throw new UserError("Invoice not found.");
  if (invoice.status === "void") throw new UserError("This invoice is void and cannot take payments.");
  const patient = await requireActivePatient(tx, invoice.patientId);
  const paid = money(invoice.amountPaid).plus(amount);
  if (paid.greaterThan(invoice.total)) {
    throw new UserError(`The amount is more than the balance due on ${invoice.invoiceNumber} (${formatMoney(invoice.balance, settings.currency)}).`);
  }
  const state = paymentState(invoice.total, paid);
  const [payment] = await tx
    .insert(payments)
    .values({
      invoiceId: invoice.id,
      patientId: invoice.patientId,
      amount: toDb(amount),
      method: draft.method,
      reference: draft.reference,
      paidAt: draft.paidAt,
      receivedById: actor.id,
      notes: draft.notes,
    })
    .returning({ id: payments.id, receiptNumber: payments.receiptNumber });
  await tx.update(invoices).set({ amountPaid: toDb(paid), balance: toDb(state.balance), status: state.status }).where(eq(invoices.id, invoice.id));
  await audit(tx, actor, {
    action: "payment.record",
    entityType: "payment",
    entityId: payment.id,
    patientId: invoice.patientId,
    summary: `Received ${formatMoney(amount, settings.currency)} by ${paymentMethodLabels[draft.method]} from ${patient.name} (${patient.code}) against ${invoice.invoiceNumber} — receipt ${payment.receiptNumber}`,
    changes: { amount: toDb(amount), method: draft.method, balance: { from: invoice.balance, to: toDb(state.balance) } },
  });
  return payment;
}

/** One amount received from a patient, split across their open invoices; each part gets its own receipt. */
export async function collectPayment(actor: Actor, input: CollectPaymentInput, settings: ClinicSettings, submissionId: string): Promise<{ id: string; receiptNumber: string }[]> {
  const parts = input.allocations.filter((a): a is { invoiceId: string; amount: string } => !!a.amount && money(a.amount).greaterThan(0));
  if (!parts.length) throw new UserError("Enter the amount received against at least one invoice.");
  if (new Set(parts.map((p) => p.invoiceId)).size !== parts.length) throw new UserError("An invoice appears twice.");
  const paidAt = zonedToUtc(input.paidOn, input.paidTime, settings.timezone);
  return db.transaction(async (tx) => {
    await claimSubmission(tx, submissionId);
    const owned = await tx
      .select({ id: invoices.id })
      .from(invoices)
      .where(and(inArray(invoices.id, parts.map((p) => p.invoiceId)), eq(invoices.patientId, input.patientId)));
    if (owned.length !== parts.length) throw new UserError("An invoice does not belong to this patient.");
    const receipts: { id: string; receiptNumber: string }[] = [];
    for (const part of parts) {
      receipts.push(await insertPayment(tx, actor, { invoiceId: part.invoiceId, amount: part.amount, method: input.method, reference: input.reference, paidAt, notes: input.notes }, settings));
    }
    return receipts;
  });
}

/** Voids a payment: it stays on record with the reason, and the invoice balance is restored. */
export async function voidPayment(actor: Actor, paymentId: string, reason: string, settings: ClinicSettings): Promise<{ invoiceId: string }> {
  return db.transaction(async (tx) => {
    const [payment] = await tx.select().from(payments).where(eq(payments.id, paymentId)).for("update");
    if (!payment) throw new UserError("Payment not found.");
    if (payment.status === "void") throw new UserError("This payment is already void.");
    const [invoice] = await tx.select().from(invoices).where(eq(invoices.id, payment.invoiceId)).for("update");
    const paid = money(invoice.amountPaid).minus(payment.amount);
    const state = paymentState(invoice.total, paid);
    await tx.update(payments).set({ status: "void", voidedAt: new Date(), voidedById: actor.id, voidReason: reason }).where(eq(payments.id, paymentId));
    await tx.update(invoices).set({ amountPaid: toDb(paid), balance: toDb(state.balance), status: state.status }).where(eq(invoices.id, invoice.id));
    await audit(tx, actor, {
      action: "payment.void",
      entityType: "payment",
      entityId: paymentId,
      patientId: payment.patientId,
      summary: `Voided receipt ${payment.receiptNumber} of ${formatMoney(payment.amount, settings.currency)} (${paymentMethodLabels[payment.method]}, ${formatDateTime(payment.paidAt, settings.timezone)}) on ${invoice.invoiceNumber} — ${reason}`,
      changes: { amount: payment.amount, reason, balance: { from: invoice.balance, to: toDb(state.balance) } },
    });
    return { invoiceId: invoice.id };
  });
}
