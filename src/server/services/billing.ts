import { and, eq, isNull, ne } from "drizzle-orm";
import { db, type DbOrTx, type Transaction } from "@/lib/db";
import { discounts, invoiceItems, invoices, payments, staff } from "@/lib/db/schema";
import { UserError } from "@/lib/action-result";
import { calculateInvoice, formatMoney, money, paymentState, toDb, type DiscountInput, type InvoiceCalculation } from "@/lib/money";
import { permissionsForRole } from "@/lib/permissions";
import { paymentMethodLabels } from "@/lib/labels";
import type { PaymentMethod } from "@/lib/billing";
import { audit, type Actor } from "./audit";
import { requireActivePatient } from "./patients";
import type { ClinicSettings } from "./settings";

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

async function discountAuthorizerName(tx: Transaction, staffId: string, settings: ClinicSettings): Promise<string> {
  const authorizer = (await listDiscountAuthorizers(settings, tx)).find((m) => m.id === staffId);
  if (!authorizer) throw new UserError("The selected person cannot authorise discounts.");
  return authorizer.fullName;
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
  const calc = calculateDraft(draft);
  let authorizer: string | null = null;
  if (calc.discountTotal.greaterThan(0)) {
    if (!draft.discountReason) throw new UserError("Give a reason for the discount.");
    if (!draft.discountAuthorizedById) throw new UserError("Select who authorised the discount.");
    authorizer = await discountAuthorizerName(tx, draft.discountAuthorizedById, settings);
  }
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
      subtotal: toDb(calc.subtotal),
      itemDiscountTotal: toDb(calc.itemDiscountTotal),
      invoiceDiscountKind: draft.invoiceDiscount?.kind ?? null,
      invoiceDiscountValue: draft.invoiceDiscount ? toDb(money(draft.invoiceDiscount.value)) : null,
      invoiceDiscountAmount: toDb(calc.invoiceDiscountAmount),
      total: toDb(calc.total),
      amountPaid: "0.00",
      balance: toDb(state.balance),
      status: state.status,
      createdById: actor.id,
    })
    .returning({ id: invoices.id, invoiceNumber: invoices.invoiceNumber });

  const items = await tx
    .insert(invoiceItems)
    .values(
      draft.lines.map((line, i) => ({
        invoiceId: invoice.id,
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
      invoiceId: invoice.id,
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
      invoiceId: invoice.id,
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
      items: draft.lines.length,
    },
  });
  return { id: invoice.id, invoiceNumber: invoice.invoiceNumber, total: toDb(calc.total) };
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
  if (!settings.enabledPaymentMethods.includes(draft.method)) throw new UserError("This payment method is not enabled in Settings.");
  const amount = money(draft.amount);
  if (!amount.greaterThan(0)) throw new UserError("Enter an amount above zero.");
  if (draft.paidAt > new Date()) throw new UserError("A payment cannot be dated in the future.");
  const [invoice] = await tx.select().from(invoices).where(eq(invoices.id, draft.invoiceId)).for("update");
  if (!invoice) throw new UserError("Invoice not found.");
  if (invoice.status === "void") throw new UserError("This invoice is void and cannot take payments.");
  const patient = await requireActivePatient(tx, invoice.patientId);
  const paid = money(invoice.amountPaid).plus(amount);
  if (paid.greaterThan(invoice.total)) {
    throw new UserError(`The amount is more than the balance due (${formatMoney(invoice.balance, settings.currency)}).`);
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
