import type { Metadata } from "next";
import { can, getSettings, requireUser } from "@/server/auth";
import { nextNumbers } from "@/server/services/settings";
import { NoAccess } from "@/components/no-access";
import { SettingsHeader } from "../settings-header";
import { BillingForm } from "./billing-form";

export const metadata: Metadata = { title: "Billing & numbering" };

export default async function BillingSettingsPage() {
  const user = await requireUser();
  if (!can(user, "settings.manage")) return <NoAccess what="the clinic's settings" />;
  const [s, next] = await Promise.all([getSettings(), nextNumbers()]);
  return (
    <div className="mx-auto max-w-5xl">
      <SettingsHeader title="Billing & numbering" description="The currency, how patients can pay, and how patient IDs and documents are numbered." />
      <BillingForm
        next={next}
        defaults={{
          currency: s.currency,
          enabledPaymentMethods: s.enabledPaymentMethods,
          patientIdPrefix: s.patientIdPrefix,
          patientIdPadding: s.patientIdPadding,
          invoicePrefix: s.invoicePrefix,
          invoicePadding: s.invoicePadding,
          receiptPrefix: s.receiptPrefix,
          receiptPadding: s.receiptPadding,
          prescriptionPrefix: s.prescriptionPrefix,
          prescriptionPadding: s.prescriptionPadding,
        }}
      />
    </div>
  );
}
