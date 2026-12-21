import Link from "next/link";
import { Receipt } from "lucide-react";
import { listPayments, PAYMENTS_PAGE_SIZE } from "@/server/services/billing-reads";
import type { ClinicSettings } from "@/server/services/settings";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/empty-state";
import { Pagination } from "@/components/pagination";
import { StatCard } from "@/components/stat-card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/table";
import { ClearFilters, DateParam, SearchParamInput, SelectParam } from "@/components/url-filters";
import { PAYMENT_METHODS } from "@/lib/billing";
import { formatDate, formatDateTime, startOfMonth, today as todayIn } from "@/lib/dates";
import { formatMoney, money } from "@/lib/money";
import { paymentMethodLabels } from "@/lib/labels";
import { flatParams, readDate, readEnum, readPage, readParam, type SearchParams } from "@/lib/search-params";
import { cn, pluralize } from "@/lib/utils";
import { VoidPaymentButton } from "./billing-actions";

export async function PaymentsView({ sp, settings, canVoid }: { sp: SearchParams; settings: ClinicSettings; canVoid: boolean }) {
  const today = todayIn(settings.timezone);
  const from = readDate(sp, "from") ?? startOfMonth(today);
  const to = readDate(sp, "to") ?? today;
  const page = readPage(sp);
  const { rows, byMethod, summary } = await listPayments(
    {
      q: readParam(sp, "q")?.slice(0, 100),
      method: readEnum(sp, "method", PAYMENT_METHODS),
      status: readEnum(sp, "status", ["completed", "void"] as const),
      from,
      to,
      page,
    },
    settings.timezone,
  );
  const currency = settings.currency;
  const collected = money(summary.collected);

  return (
    <>
      <div className="mb-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <div className="grid grid-cols-2 gap-4">
          <StatCard label="Collected" value={formatMoney(collected, currency)} tone={collected.greaterThan(0) ? "green" : undefined} hint={`${pluralize(summary.receipts, "receipt")} · ${formatDate(from)} – ${formatDate(to)}`} />
          <StatCard label="Voided" value={formatMoney(summary.voidedAmount, currency)} hint={summary.voided ? `${pluralize(summary.voided, "receipt")}, kept on record` : "None"} />
        </div>
        <Card className="px-5 py-4">
          <p className="text-xs text-muted-foreground">Collected by method</p>
          {byMethod.length === 0 ? (
            <p className="mt-2 text-[13px] text-muted-foreground">No payments in this period.</p>
          ) : (
            <ul className="mt-2 space-y-1.5">
              {byMethod.map((m) => {
                const share = collected.isZero() ? 0 : money(m.amount).dividedBy(collected).times(100).toNumber();
                return (
                  <li key={m.method} className="grid grid-cols-[110px_minmax(0,1fr)_auto] items-center gap-3 text-[13px]">
                    <span className="truncate">{paymentMethodLabels[m.method]}</span>
                    <span className="h-1.5 overflow-hidden rounded-full bg-muted">
                      <span className="block h-full rounded-full bg-brand" style={{ width: `${share}%` }} />
                    </span>
                    <span className="whitespace-nowrap text-right font-medium tabular-nums">
                      {formatMoney(m.amount, currency)} <span className="font-normal text-muted-foreground">({m.count})</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-2 border-b border-border p-4 2xl:flex-row 2xl:items-center">
          <SearchParamInput placeholder="Receipt, reference, invoice or patient" className="2xl:max-w-xs" />
          <div className="flex flex-wrap items-center gap-2">
            <SelectParam name="method" placeholder="All methods" options={PAYMENT_METHODS.map((m) => ({ value: m, label: paymentMethodLabels[m] }))} />
            <SelectParam
              name="status"
              placeholder="Received and void"
              options={[
                { value: "completed", label: "Received" },
                { value: "void", label: "Void" },
              ]}
            />
            <DateParam name="from" label="From" />
            <DateParam name="to" label="to" />
            <ClearFilters keys={["q", "method", "status", "from", "to"]} />
          </div>
        </div>
        {rows.length === 0 ? (
          <EmptyState icon={Receipt} title="No payments found" description="No payment was recorded in this period with the current filters." />
        ) : (
          <>
            <Table>
              <THead>
                <tr>
                  <TH>Receipt</TH>
                  <TH>Received</TH>
                  <TH>Patient</TH>
                  <TH>Method</TH>
                  <TH className="text-right">Amount</TH>
                  <TH />
                </tr>
              </THead>
              <TBody>
                {rows.map((p) => {
                  const voided = p.status === "void";
                  return (
                    <TR key={p.id} className={cn(voided && "opacity-70")}>
                      <TD className="whitespace-nowrap">
                        <span className="font-mono text-[13px] font-medium">{p.receiptNumber}</span>
                        <span className="block text-xs text-muted-foreground">
                          for{" "}
                          <Link href={`/billing/invoices/${p.invoiceId}`} className="font-mono text-brand hover:underline">
                            {p.invoiceNumber}
                          </Link>
                        </span>
                        {voided && <span className="block max-w-[220px] truncate text-xs text-danger" title={p.voidReason ?? undefined}>Void: {p.voidReason}</span>}
                      </TD>
                      <TD className="whitespace-nowrap text-muted-foreground">
                        {formatDateTime(p.paidAt, settings.timezone)}
                        {p.receivedByName && <span className="block text-xs">by {p.receivedByName}</span>}
                      </TD>
                      <TD className="whitespace-nowrap">
                        <Link href={`/patients/${p.patientId}?tab=billing`} className="font-medium hover:text-brand">
                          {p.patientName}
                        </Link>
                        <span className="block font-mono text-xs text-muted-foreground">{p.patientCode}</span>
                      </TD>
                      <TD className="whitespace-nowrap">
                        {paymentMethodLabels[p.method]}
                        {p.reference && <span className="block text-xs text-muted-foreground">Ref {p.reference}</span>}
                      </TD>
                      <TD className={cn("whitespace-nowrap text-right font-medium tabular-nums", voided && "line-through")}>{formatMoney(p.amount, currency)}</TD>
                      <TD className="text-right">{voided ? <Badge>Void</Badge> : canVoid ? <VoidPaymentButton paymentId={p.id} label={`receipt ${p.receiptNumber}`} /> : null}</TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
            <Pagination page={page} pageSize={PAYMENTS_PAGE_SIZE} total={summary.count} params={flatParams(sp)} basePath="/billing" />
          </>
        )}
      </Card>
    </>
  );
}
