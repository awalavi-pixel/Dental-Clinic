"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { failure, handleActionError, success, validationFailure, type ActionResult } from "@/lib/action-result";
import { money } from "@/lib/money";
import { actorFor, getSettings, requirePermission } from "../auth";
import {
  collectPayment,
  collectPaymentSchema,
  createInvoice,
  invoiceEditSchema,
  newInvoiceSchema,
  updateInvoice,
  voidInvoice,
  voidPayment,
  voidReasonSchema,
  type CollectPaymentFormInput,
  type InvoiceEditFormInput,
  type InvoiceFormInput,
} from "../services/billing";

export async function createInvoiceAction(input: InvoiceFormInput, submissionId: string): Promise<ActionResult> {
  let destination: string;
  try {
    const user = await requirePermission("billing.create");
    const parsed = newInvoiceSchema.safeParse(input);
    if (!parsed.success) return validationFailure(parsed.error);
    if (parsed.data.payment?.amount && money(parsed.data.payment.amount).greaterThan(0)) await requirePermission("payments.record");
    const { id } = await createInvoice(await actorFor(user), parsed.data, await getSettings(), z.uuid().parse(submissionId));
    destination = `/billing/invoices/${id}?created=1`;
  } catch (error) {
    return handleActionError(error);
  }
  revalidatePath("/", "layout");
  redirect(destination);
}

export async function updateInvoiceAction(invoiceId: string, input: InvoiceEditFormInput): Promise<ActionResult> {
  let destination: string;
  try {
    const user = await requirePermission("billing.create");
    const id = z.uuid().parse(invoiceId);
    const parsed = invoiceEditSchema.safeParse(input);
    if (!parsed.success) return validationFailure(parsed.error);
    await updateInvoice(await actorFor(user), id, parsed.data, await getSettings());
    destination = `/billing/invoices/${id}?updated=1`;
  } catch (error) {
    return handleActionError(error);
  }
  revalidatePath("/", "layout");
  redirect(destination);
}

export async function collectPaymentAction(input: CollectPaymentFormInput, submissionId: string): Promise<ActionResult> {
  let destination: string;
  try {
    const user = await requirePermission("payments.record");
    const parsed = collectPaymentSchema.safeParse(input);
    if (!parsed.success) return validationFailure(parsed.error);
    const receipts = await collectPayment(await actorFor(user), parsed.data, await getSettings(), z.uuid().parse(submissionId));
    const paidInvoices = parsed.data.allocations.filter((a) => a.amount && money(a.amount).greaterThan(0));
    destination =
      paidInvoices.length === 1
        ? `/billing/invoices/${paidInvoices[0].invoiceId}?paid=${encodeURIComponent(receipts[0].receiptNumber)}`
        : `/patients/${parsed.data.patientId}?tab=billing&paid=${receipts.length}`;
  } catch (error) {
    return handleActionError(error);
  }
  revalidatePath("/", "layout");
  redirect(destination);
}

function parseReason(reason: string) {
  const parsed = voidReasonSchema.safeParse(reason);
  return parsed.success ? { reason: parsed.data } : { error: failure(parsed.error.issues[0].message, { reason: [parsed.error.issues[0].message] }) };
}

export async function voidInvoiceAction(invoiceId: string, reason: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("payments.void");
    const checked = parseReason(reason);
    if (checked.error) return checked.error;
    await voidInvoice(await actorFor(user), z.uuid().parse(invoiceId), checked.reason, await getSettings());
    revalidatePath("/", "layout");
    return success("Invoice voided. It stays on file with the reason.");
  } catch (error) {
    return handleActionError(error);
  }
}

export async function voidPaymentAction(paymentId: string, reason: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("payments.void");
    const checked = parseReason(reason);
    if (checked.error) return checked.error;
    await voidPayment(await actorFor(user), z.uuid().parse(paymentId), checked.reason, await getSettings());
    revalidatePath("/", "layout");
    return success("Payment voided. The receipt stays on record and the balance is restored.");
  } catch (error) {
    return handleActionError(error);
  }
}
