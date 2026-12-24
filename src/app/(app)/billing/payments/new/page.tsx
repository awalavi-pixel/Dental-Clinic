import type { Metadata } from "next";
import Link from "@/components/link";
import { notFound } from "next/navigation";
import { can, getSettings, requireUser } from "@/server/auth";
import { listOpenInvoices } from "@/server/services/billing-reads";
import { getPatient } from "@/server/services/patients";
import { NoAccess } from "@/components/no-access";
import { PageHeader } from "@/components/page-header";
import { Alert } from "@/components/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ChoosePatient } from "@/components/choose-patient";
import type { PaymentMethod } from "@/lib/billing";
import { today, toZoned } from "@/lib/dates";
import { readUuid } from "@/lib/search-params";
import { PaymentForm } from "./payment-form";

export const metadata: Metadata = { title: "Record payment" };

function Shell({ description, children }: { description?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Record payment" description={description} />
      {children}
    </div>
  );
}

export default async function NewPaymentPage({ searchParams }: PageProps<"/billing/payments/new">) {
  const user = await requireUser();
  if (!can(user, "payments.record")) return <NoAccess what="payment recording" />;
  const [sp, settings] = await Promise.all([searchParams, getSettings()]);
  const patientId = readUuid(sp, "patient");
  if (!patientId) {
    return (
      <Shell description="Choose the patient who is paying.">
        <Card className="max-w-xl">
          <CardContent className="pt-6">
            <ChoosePatient basePath="/billing/payments/new" />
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
          Restore it from the patient file before recording payments.
        </Alert>
      </Shell>
    );
  }
  const invoices = await listOpenInvoices(patientId);
  const description = `From ${patient.fullName} (${patient.patientCode}). Each invoice paid gets its own receipt number.`;
  if (!invoices.length) {
    return (
      <Shell description={description}>
        <Alert
          variant="info"
          title="Nothing is outstanding"
          action={
            can(user, "billing.create") ? (
              <Button variant="outline" size="sm" asChild>
                <Link href={`/billing/invoices/new?patient=${patientId}`}>Create invoice</Link>
              </Button>
            ) : undefined
          }
        >
          {patient.fullName} has no unpaid invoices. A payment is always recorded against an invoice.
        </Alert>
      </Shell>
    );
  }
  const invoiceParam = readUuid(sp, "invoice");
  const now = toZoned(new Date(), settings.timezone);

  return (
    <Shell description={description}>
      <PaymentForm
        patientId={patientId}
        invoices={invoices}
        initialInvoiceId={invoiceParam && invoices.some((i) => i.id === invoiceParam) ? invoiceParam : null}
        methods={settings.enabledPaymentMethods as PaymentMethod[]}
        currency={settings.currency}
        today={today(settings.timezone)}
        nowTime={now.time}
      />
    </Shell>
  );
}
