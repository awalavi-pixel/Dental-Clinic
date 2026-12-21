import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { can, getSettings, requireUser } from "@/server/auth";
import { listBillableRecords } from "@/server/services/billing-reads";
import { getPatient } from "@/server/services/patients";
import { NoAccess } from "@/components/no-access";
import { PageHeader } from "@/components/page-header";
import { Alert } from "@/components/alert";
import { Card, CardContent } from "@/components/ui/card";
import { ChoosePatient } from "@/components/choose-patient";
import { readUuid } from "@/lib/search-params";
import { InvoiceForm } from "../invoice-form";
import { invoiceFormContext, recordOption } from "../form-context";
import { lineFromRecord } from "../lines";

export const metadata: Metadata = { title: "New invoice" };

function Shell({ description, children }: { description?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="New invoice" description={description} />
      {children}
    </div>
  );
}

export default async function NewInvoicePage({ searchParams }: PageProps<"/billing/invoices/new">) {
  const user = await requireUser();
  if (!can(user, "billing.create")) return <NoAccess what="invoicing" />;
  const [sp, settings] = await Promise.all([searchParams, getSettings()]);
  const patientId = readUuid(sp, "patient");
  if (!patientId) {
    return (
      <Shell description="Choose the patient to invoice.">
        <Card className="max-w-xl">
          <CardContent className="pt-6">
            <ChoosePatient basePath="/billing/invoices/new" />
          </CardContent>
        </Card>
      </Shell>
    );
  }
  const patient = await getPatient(patientId);
  if (!patient) notFound();
  if (patient.deletedAt) {
    return (
      <Shell>
        <Alert variant="warning" title="This patient's record is archived">
          Restore it from the patient file before invoicing.
        </Alert>
      </Shell>
    );
  }

  const [records, context] = await Promise.all([listBillableRecords(patientId), invoiceFormContext(user, settings, patient.dateOfBirth)]);
  const visitParam = readUuid(sp, "visit");
  const visitRecords = visitParam ? records.filter((r) => r.visitId === visitParam) : [];
  const visitId = visitRecords.length ? visitParam! : null;
  const dentistId =
    [visitRecords[0]?.dentistId, patient.assignedDentistId, user.isDentist ? user.id : null].find((id) => id && context.dentists.some((d) => d.id === id)) ?? "";

  return (
    <Shell description={`For ${patient.fullName} (${patient.patientCode}). The invoice number is assigned when it is saved.`}>
      <InvoiceForm
        target={{ kind: "create", patientId, visitId }}
        initial={{
          dentistId,
          issueDate: context.today,
          dueDate: "",
          notes: "",
          items: visitRecords.map((r) => lineFromRecord(recordOption(r))),
          invoiceDiscountKind: "",
          invoiceDiscountValue: "",
          discountReason: "",
          discountAuthorizedById: context.billing.authorizers.some((a) => a.id === user.id) ? user.id : "",
        }}
        records={records.map(recordOption)}
        {...context}
      />
    </Shell>
  );
}
