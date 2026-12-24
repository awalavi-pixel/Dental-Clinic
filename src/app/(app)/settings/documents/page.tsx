import type { Metadata } from "next";
import Link from "@/components/link";
import { ExternalLink } from "lucide-react";
import { can, getSettings, requireUser } from "@/server/auth";
import { latestDocuments } from "@/server/services/settings";
import { NoAccess } from "@/components/no-access";
import { Button } from "@/components/ui/button";
import type { ToothNotation } from "@/lib/teeth";
import { SettingsHeader } from "../settings-header";
import { DocumentsForm } from "./documents-form";

export const metadata: Metadata = { title: "Invoices & prescriptions" };

export default async function DocumentSettingsPage() {
  const user = await requireUser();
  if (!can(user, "settings.manage")) return <NoAccess what="the clinic's settings" />;
  const [settings, latest] = await Promise.all([getSettings(), latestDocuments()]);
  return (
    <div className="mx-auto max-w-5xl">
      <SettingsHeader
        title="Invoices & prescriptions"
        description="The texts printed on them. Name, logo and contact details come from the clinic profile."
        actions={
          <>
            {latest.invoiceId && can(user, "billing.view") && (
              <Button asChild variant="outline">
                <a href={`/billing/invoices/${latest.invoiceId}/pdf`} target="_blank" rel="noreferrer">
                  <ExternalLink /> Latest invoice
                </a>
              </Button>
            )}
            {latest.prescriptionId && can(user, "medical.view") && (
              <Button asChild variant="outline">
                <a href={`/prescriptions/${latest.prescriptionId}/pdf`} target="_blank" rel="noreferrer">
                  <ExternalLink /> Latest prescription
                </a>
              </Button>
            )}
          </>
        }
      />
      <DocumentsForm
        defaults={{
          invoiceTerms: settings.invoiceTerms,
          invoiceFooter: settings.invoiceFooter,
          prescriptionFooter: settings.prescriptionFooter,
          toothNumbering: settings.toothNumbering as ToothNotation,
        }}
        automaticFooter={`${settings.name} - ${settings.phone}`}
      />
      {can(user, "prescriptions.write") && (
        <p className="mt-4 text-[13px] text-muted-foreground">
          Medicines that are often prescribed together are saved as{" "}
          <Link href="/prescriptions?tab=templates" className="font-medium text-brand hover:underline">
            prescription templates
          </Link>
          .
        </p>
      )}
    </div>
  );
}
