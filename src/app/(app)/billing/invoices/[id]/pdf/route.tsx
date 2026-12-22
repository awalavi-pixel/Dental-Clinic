import { z } from "zod";
import { db } from "@/lib/db";
import { actorFor, requirePermission } from "@/server/auth";
import { audit } from "@/server/services/audit";
import { getInvoice } from "@/server/services/billing-reads";
import { loadDocumentSettings } from "@/server/services/settings";
import { InvoiceDocument } from "@/server/pdf/billing-documents";
import { pdfResponse } from "@/server/pdf/respond";

export async function GET(_request: Request, { params }: RouteContext<"/billing/invoices/[id]/pdf">) {
  let user;
  try {
    user = await requirePermission("billing.view");
  } catch (error) {
    return new Response((error as Error).message, { status: 403 });
  }
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return new Response("Invoice not found", { status: 404 });
  const [invoice, settings] = await Promise.all([getInvoice(id), loadDocumentSettings()]);
  if (!invoice) return new Response("Invoice not found", { status: 404 });
  const response = await pdfResponse(<InvoiceDocument invoice={invoice} settings={settings} />, `${invoice.invoiceNumber}.pdf`);
  await audit(db, await actorFor(user), {
    action: "invoice.print",
    entityType: "invoice",
    entityId: invoice.id,
    patientId: invoice.patientId,
    summary: `Downloaded invoice ${invoice.invoiceNumber} as PDF`,
  });
  return response;
}
