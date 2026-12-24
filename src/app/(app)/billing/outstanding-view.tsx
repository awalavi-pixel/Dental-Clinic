import Link from "@/components/link";
import { CircleCheck, CreditCard } from "lucide-react";
import { listOutstanding, OUTSTANDING_PAGE_SIZE } from "@/server/services/billing-reads";
import type { ClinicSettings } from "@/server/services/settings";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/empty-state";
import { Pagination } from "@/components/pagination";
import { StatCard } from "@/components/stat-card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/table";
import { SearchParamInput } from "@/components/url-filters";
import { daysBetween, formatDate, today as todayIn } from "@/lib/dates";
import { formatAmount, formatMoney, money } from "@/lib/money";
import { flatParams, readPage, readParam, type SearchParams } from "@/lib/search-params";
import { fillTemplate, internationalNumber, pluralize } from "@/lib/utils";
import { PaymentReminderButton } from "./billing-actions";

export async function OutstandingView({ sp, settings, canCollect }: { sp: SearchParams; settings: ClinicSettings; canCollect: boolean }) {
  const today = todayIn(settings.timezone);
  const page = readPage(sp);
  const q = readParam(sp, "q")?.slice(0, 100);
  const { rows, summary } = await listOutstanding({ q, page }, today);
  const currency = settings.currency;
  const amount = (v: string) => (money(v).isZero() ? <span className="text-muted-foreground">—</span> : formatAmount(v));

  return (
    <>
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-5">
        <StatCard label="Total outstanding" value={formatMoney(summary.balance, currency)} tone={money(summary.balance).greaterThan(0) ? "red" : undefined} hint={`${pluralize(summary.patients, "patient")} · ${pluralize(summary.invoices, "invoice")}`} />
        <StatCard label="0–30 days" value={formatMoney(summary.current, currency)} />
        <StatCard label="31–60 days" value={formatMoney(summary.days31to60, currency)} />
        <StatCard label="61–90 days" value={formatMoney(summary.days61to90, currency)} tone={money(summary.days61to90).greaterThan(0) ? "amber" : undefined} />
        <StatCard label="Over 90 days" value={formatMoney(summary.over90, currency)} tone={money(summary.over90).greaterThan(0) ? "red" : undefined} />
      </div>

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-2 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
          <SearchParamInput placeholder="Patient name, ID or phone" className="sm:max-w-xs" />
          <p className="text-xs text-muted-foreground">Aged by invoice date. Balances are what each patient still owes on valid invoices.</p>
        </div>
        {rows.length === 0 ? (
          <EmptyState icon={CircleCheck} title={q ? "Nobody found who owes anything" : "Nothing outstanding"} description={q ? "Patients who have paid everything are not listed here." : "No patient has an unpaid balance."} />
        ) : (
          <>
            <Table>
              <THead>
                <tr>
                  <TH>Patient</TH>
                  <TH>Invoices</TH>
                  <TH>Oldest</TH>
                  <TH className="text-right">0–30</TH>
                  <TH className="text-right">31–60</TH>
                  <TH className="text-right">61–90</TH>
                  <TH className="text-right">90+</TH>
                  <TH className="text-right">Balance ({currency})</TH>
                  <TH />
                </tr>
              </THead>
              <TBody>
                {rows.map((r) => {
                  const message = fillTemplate(settings.whatsappPaymentTemplate, {
                    patient: r.patientName,
                    clinic: settings.name,
                    amount: formatMoney(r.balance, currency),
                    invoice: r.invoiceNumbers,
                    phone: settings.phone,
                  });
                  return (
                    <TR key={r.patientId}>
                      <TD>
                        <Link href={`/patients/${r.patientId}?tab=billing`} className="font-medium hover:text-brand">
                          {r.patientName}
                        </Link>
                        <span className="block whitespace-nowrap text-xs text-muted-foreground">
                          <span className="font-mono">{r.patientCode}</span> · {r.phone}
                        </span>
                        {r.archived && <Badge tone="red">Archived</Badge>}
                      </TD>
                      <TD className="max-w-[200px]">
                        <span className="line-clamp-2 font-mono text-xs text-muted-foreground" title={r.invoiceNumbers}>
                          {r.invoiceNumbers}
                        </span>
                      </TD>
                      <TD className="whitespace-nowrap text-muted-foreground">
                        {formatDate(r.oldest)}
                        <span className="block text-xs">{pluralize(daysBetween(r.oldest, today), "day")} ago</span>
                      </TD>
                      <TD className="whitespace-nowrap text-right tabular-nums">{amount(r.current)}</TD>
                      <TD className="whitespace-nowrap text-right tabular-nums">{amount(r.days31to60)}</TD>
                      <TD className="whitespace-nowrap text-right tabular-nums text-amber-700 dark:text-amber-400">{amount(r.days61to90)}</TD>
                      <TD className="whitespace-nowrap text-right tabular-nums text-danger">{amount(r.over90)}</TD>
                      <TD className="whitespace-nowrap text-right font-semibold tabular-nums">{formatAmount(r.balance)}</TD>
                      <TD>
                        {!r.archived && (
                          <div className="flex items-center justify-end gap-1">
                            <PaymentReminderButton compact patientId={r.patientId} message={message} chatUrl={`https://wa.me/${internationalNumber(r.whatsapp ?? r.phone)}?text=${encodeURIComponent(message)}`} />
                            {canCollect && (
                              <Button variant="outline" size="sm" asChild>
                                <Link href={`/billing/payments/new?patient=${r.patientId}`}>
                                  <CreditCard /> Collect
                                </Link>
                              </Button>
                            )}
                          </div>
                        )}
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
            <Pagination page={page} pageSize={OUTSTANDING_PAGE_SIZE} total={summary.patients} params={flatParams(sp)} basePath="/billing" />
          </>
        )}
      </Card>
    </>
  );
}
