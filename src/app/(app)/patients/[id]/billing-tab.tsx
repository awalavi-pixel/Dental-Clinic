import Link from "next/link";
import { CreditCard, FilePlus2, FileText } from "lucide-react";
import { can, type CurrentUser } from "@/server/auth";
import { listBillableRecords, listPatientInvoices, listPatientPayments } from "@/server/services/billing-reads";
import type { ClinicSettings } from "@/server/services/settings";
import { Alert } from "@/components/alert";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/empty-state";
import { Table, TBody, TD, TH, THead, TR } from "@/components/table";
import { formatDate, formatDateTime, today } from "@/lib/dates";
import { formatMoney, money, sum } from "@/lib/money";
import { invoiceStatusMeta, paymentMethodLabels } from "@/lib/labels";
import { cn, pluralize } from "@/lib/utils";

export async function BillingTab({
  patientId,
  user,
  settings,
  active,
  paidCount,
}: {
  patientId: string;
  user: CurrentUser;
  settings: ClinicSettings;
  active: boolean;
  paidCount: number | null;
}) {
  const [invoices, payments, unbilled] = await Promise.all([listPatientInvoices(patientId), listPatientPayments(patientId), listBillableRecords(patientId)]);
  const currency = settings.currency;
  const tz = settings.timezone;
  const clinicToday = today(tz);
  const outstanding = sum(invoices.filter((i) => i.status !== "void").map((i) => i.balance));
  const unbilledValue = sum(unbilled.map((r) => r.cost));

  return (
    <div className="space-y-6">
      {paidCount !== null && (
        <Alert variant="success" title="Payment recorded">
          {pluralize(paidCount, "receipt")} issued. {outstanding.greaterThan(0) ? `${formatMoney(outstanding, currency)} is still outstanding.` : "Nothing is outstanding now."}
        </Alert>
      )}
      {unbilled.length > 0 && (
        <Alert
          variant="warning"
          title={`${pluralize(unbilled.length, "treatment")} not invoiced (${formatMoney(unbilledValue, currency)})`}
          action={
            active && can(user, "billing.create") ? (
              <Button variant="outline" size="sm" asChild>
                <Link href={`/billing/invoices/new?patient=${patientId}`}>Invoice them</Link>
              </Button>
            ) : undefined
          }
        >
          {unbilled.map((r) => r.treatmentName).join(", ")}
        </Alert>
      )}

      <Card className="overflow-hidden">
        <CardHeader className="flex flex-row items-center justify-between gap-3">
          <CardTitle>Invoices</CardTitle>
          <div className="flex gap-2">
            {active && can(user, "payments.record") && outstanding.greaterThan(0) && (
              <Button variant="brand" size="sm" asChild>
                <Link href={`/billing/payments/new?patient=${patientId}`}>
                  <CreditCard /> Collect {formatMoney(outstanding, currency)}
                </Link>
              </Button>
            )}
            {active && can(user, "billing.create") && (
              <Button variant="outline" size="sm" asChild>
                <Link href={`/billing/invoices/new?patient=${patientId}`}>
                  <FilePlus2 /> New invoice
                </Link>
              </Button>
            )}
          </div>
        </CardHeader>
        {invoices.length === 0 ? (
          <EmptyState icon={FileText} title="No invoices yet" />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Invoice</TH>
                <TH>Date</TH>
                <TH className="text-right">Total</TH>
                <TH className="text-right">Discount</TH>
                <TH className="text-right">Paid</TH>
                <TH className="text-right">Balance</TH>
                <TH>Status</TH>
              </tr>
            </THead>
            <TBody>
              {invoices.map((i) => {
                const open = i.status !== "void" && money(i.balance).greaterThan(0);
                const overdue = open && !!i.dueDate && i.dueDate < clinicToday;
                return (
                  <TR key={i.id} className={cn(i.status === "void" && "opacity-60")}>
                    <TD className="max-w-[280px]">
                      <Link href={`/billing/invoices/${i.id}`} className="font-mono text-[13px] font-medium text-brand hover:underline">
                        {i.invoiceNumber}
                      </Link>
                      {i.items && <span className="block truncate text-xs text-muted-foreground">{i.items}</span>}
                    </TD>
                    <TD className="whitespace-nowrap text-muted-foreground">
                      {formatDate(i.issueDate)}
                      {i.dueDate && <span className={cn("block text-xs", overdue && "text-danger")}>Due {formatDate(i.dueDate)}</span>}
                    </TD>
                    <TD className="whitespace-nowrap text-right tabular-nums">{formatMoney(i.total, currency)}</TD>
                    <TD className="whitespace-nowrap text-right tabular-nums text-muted-foreground">{money(i.discount).greaterThan(0) ? formatMoney(i.discount, currency) : "—"}</TD>
                    <TD className="whitespace-nowrap text-right tabular-nums text-muted-foreground">{formatMoney(i.amountPaid, currency)}</TD>
                    <TD className={cn("whitespace-nowrap text-right font-medium tabular-nums", open && "text-danger")}>{i.status === "void" ? "—" : formatMoney(i.balance, currency)}</TD>
                    <TD>
                      <div className="flex flex-wrap gap-1">
                        <StatusBadge meta={invoiceStatusMeta} value={i.status} />
                        {overdue && <Badge tone="red">Overdue</Badge>}
                      </div>
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Card>

      <Card className="overflow-hidden">
        <CardHeader>
          <CardTitle>Payments</CardTitle>
        </CardHeader>
        {payments.length === 0 ? (
          <EmptyState icon={CreditCard} title="No payments yet" />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Receipt</TH>
                <TH>Received</TH>
                <TH>Invoice</TH>
                <TH>Method</TH>
                <TH>By</TH>
                <TH className="text-right">Amount</TH>
              </tr>
            </THead>
            <TBody>
              {payments.map((p) => {
                const voided = p.status === "void";
                return (
                  <TR key={p.id} className={cn(voided && "opacity-60")}>
                    <TD>
                      <span className="font-mono text-[13px] font-medium">{p.receiptNumber}</span>
                      {voided && <span className="block text-xs text-danger">Void: {p.voidReason}</span>}
                    </TD>
                    <TD className="whitespace-nowrap text-muted-foreground">{formatDateTime(p.paidAt, tz)}</TD>
                    <TD>
                      <Link href={`/billing/invoices/${p.invoiceId}`} className="font-mono text-[13px] text-brand hover:underline">
                        {p.invoiceNumber}
                      </Link>
                    </TD>
                    <TD className="whitespace-nowrap">
                      {paymentMethodLabels[p.method]}
                      {p.reference && <span className="block text-xs text-muted-foreground">Ref {p.reference}</span>}
                    </TD>
                    <TD className="whitespace-nowrap text-muted-foreground">{p.receivedByName ?? "—"}</TD>
                    <TD className={cn("whitespace-nowrap text-right font-medium tabular-nums", voided && "line-through")}>{formatMoney(p.amount, currency)}</TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Card>
    </div>
  );
}
