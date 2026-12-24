import Link from "@/components/link";
import type { Metadata } from "next";
import { CreditCard, FilePlus2 } from "lucide-react";
import { can, getSettings, requireUser } from "@/server/auth";
import { PageHeader } from "@/components/page-header";
import { NoAccess } from "@/components/no-access";
import { Button } from "@/components/ui/button";
import { LinkTabs } from "@/components/link-tabs";
import { readEnum } from "@/lib/search-params";
import { InvoicesView } from "./invoices-view";
import { PaymentsView } from "./payments-view";
import { OutstandingView } from "./outstanding-view";
import { DiscountsView } from "./discounts-view";

export const metadata: Metadata = { title: "Billing & Payments" };

const TABS = ["invoices", "payments", "outstanding", "discounts"] as const;

export default async function BillingPage({ searchParams }: PageProps<"/billing">) {
  const user = await requireUser();
  if (!can(user, "billing.view")) return <NoAccess what="billing" />;
  const [settings, sp] = await Promise.all([getSettings(), searchParams]);
  const tab = readEnum(sp, "tab", TABS) ?? "invoices";

  return (
    <>
      <PageHeader
        title="Billing & Payments"
        description="Invoices, receipts, balances and discounts. Amounts billed, collected and outstanding are reported separately."
        actions={
          <>
            {can(user, "payments.record") && (
              <Button variant="outline" asChild>
                <Link href="/billing/payments/new">
                  <CreditCard /> Record payment
                </Link>
              </Button>
            )}
            {can(user, "billing.create") && (
              <Button variant="brand" asChild>
                <Link href="/billing/invoices/new">
                  <FilePlus2 /> New invoice
                </Link>
              </Button>
            )}
          </>
        }
      />
      <LinkTabs
        className="mb-6"
        active={tab}
        tabs={[
          { key: "invoices", label: "Invoices", href: "/billing" },
          { key: "payments", label: "Payments", href: "/billing?tab=payments" },
          { key: "outstanding", label: "Outstanding", href: "/billing?tab=outstanding" },
          { key: "discounts", label: "Discount register", href: "/billing?tab=discounts" },
        ]}
      />
      {tab === "invoices" && <InvoicesView sp={sp} settings={settings} />}
      {tab === "payments" && <PaymentsView sp={sp} settings={settings} canVoid={can(user, "payments.void")} />}
      {tab === "outstanding" && <OutstandingView sp={sp} settings={settings} canCollect={can(user, "payments.record")} />}
      {tab === "discounts" && <DiscountsView sp={sp} settings={settings} />}
    </>
  );
}
