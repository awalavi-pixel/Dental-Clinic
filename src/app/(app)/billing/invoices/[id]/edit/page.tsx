import type { Metadata } from "next";
import Link from "@/components/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { can, getSettings, requireUser } from "@/server/auth";
import { getInvoice, listBillableRecords } from "@/server/services/billing-reads";
import { getPatient } from "@/server/services/patients";
import { NoAccess } from "@/components/no-access";
import { PageHeader } from "@/components/page-header";
import { Alert } from "@/components/alert";
import { Button } from "@/components/ui/button";
import { formatMoney, money } from "@/lib/money";
import { InvoiceForm } from "../../invoice-form";
import { invoiceFormContext, recordOption } from "../../form-context";

export const metadata: Metadata = { title: "Correct invoice" };

export default async function EditInvoicePage({ params }: PageProps<"/billing/invoices/[id]/edit">) {
  const user = await requireUser();
  if (!can(user, "billing.create")) return <NoAccess what="invoice corrections" />;
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [invoice, settings] = await Promise.all([getInvoice(id), getSettings()]);
  if (!invoice) notFound();
  const back = (
    <Button variant="outline" size="sm" asChild>
      <Link href={`/billing/invoices/${id}`}>Back to invoice</Link>
    </Button>
  );
  if (invoice.status === "void" || invoice.patient.archived) {
    return (
      <div className="mx-auto max-w-3xl">
        <PageHeader title={`Correct ${invoice.invoiceNumber}`} />
        <Alert variant="warning" title={invoice.status === "void" ? "A void invoice cannot be corrected" : "The patient's record is archived"} action={back}>
          {invoice.status === "void" ? "Create a new invoice instead." : "Restore the patient's record before correcting their invoices."}
        </Alert>
      </div>
    );
  }

  const patient = await getPatient(invoice.patientId);
  if (!patient) notFound();
  const [records, context] = await Promise.all([listBillableRecords(invoice.patientId, invoice.id), invoiceFormContext(user, settings, patient.dateOfBirth)]);
  const activeDiscount = invoice.discounts.find((d) => !d.supersededAt);
  const paid = money(invoice.amountPaid);

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title={`Correct ${invoice.invoiceNumber}`}
        description={`${patient.fullName} (${patient.patientCode}). The invoice keeps its number${paid.greaterThan(0) ? ` and the ${formatMoney(paid, settings.currency)} already paid` : ""}; the previous version is kept in the audit log.`}
        actions={back}
      />
      <InvoiceForm
        target={{ kind: "edit", invoiceId: invoice.id, amountPaid: invoice.amountPaid }}
        initial={{
          dentistId: invoice.dentistId ?? "",
          issueDate: invoice.issueDate,
          dueDate: invoice.dueDate ?? "",
          notes: invoice.notes ?? "",
          items: invoice.items.map((item) => ({
            treatmentId: item.treatmentId ?? "",
            treatmentRecordId: item.treatmentRecordId ?? "",
            description: item.description,
            teeth: item.toothNumbers,
            quantity: String(item.quantity),
            unitPrice: money(item.unitPrice).toString(),
            discountKind: item.discountKind ?? "",
            discountValue: item.discountValue ? money(item.discountValue).toString() : "",
          })),
          invoiceDiscountKind: invoice.invoiceDiscountKind ?? "",
          invoiceDiscountValue: invoice.invoiceDiscountValue ? money(invoice.invoiceDiscountValue).toString() : "",
          discountReason: activeDiscount?.reason ?? "",
          discountAuthorizedById: activeDiscount?.authorizedById ?? "",
        }}
        records={records.map(recordOption)}
        {...context}
      />
    </div>
  );
}
