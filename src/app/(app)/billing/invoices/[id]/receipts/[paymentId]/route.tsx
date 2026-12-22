import { z } from "zod";
import { db } from "@/lib/db";
import { actorFor, requirePermission } from "@/server/auth";
import { audit } from "@/server/services/audit";
import { getInvoice } from "@/server/services/billing-reads";
import { loadDocumentSettings } from "@/server/services/settings";
import { ReceiptDocument } from "@/server/pdf/billing-documents";
import { pdfResponse } from "@/server/pdf/respond";

export async function GET(_request: Request, { params }: RouteContext<"/billing/invoices/[id]/receipts/[paymentId]">) {
  let user;
  try {
    user = await requirePermission("billing.view");
  } catch (error) {
    return new Response((error as Error).message, { status: 403 });
  }
  const { id, paymentId } = await params;
  if (!z.uuid().safeParse(id).success || !z.uuid().safeParse(paymentId).success) return new Response("Receipt not found", { status: 404 });
  const [invoice, settings] = await Promise.all([getInvoice(id), loadDocumentSettings()]);
  const payment = invoice?.payments.find((p) => p.id === paymentId);
  if (!invoice || !payment) return new Response("Receipt not found", { status: 404 });
  const response = await pdfResponse(<ReceiptDocument invoice={invoice} paymentId={paymentId} settings={settings} />, `${payment.receiptNumber}.pdf`);
  await audit(db, await actorFor(user), {
    action: "payment.print",
    entityType: "payment",
    entityId: payment.id,
    patientId: invoice.patientId,
    summary: `Downloaded receipt ${payment.receiptNumber} as PDF`,
  });
  return response;
}
