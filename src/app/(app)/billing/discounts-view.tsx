import Link from "next/link";
import { BadgePercent } from "lucide-react";
import { DISCOUNTS_PAGE_SIZE, listDiscountRegister } from "@/server/services/billing-reads";
import { listDiscountAuthorizers } from "@/server/services/billing";
import type { ClinicSettings } from "@/server/services/settings";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/empty-state";
import { Pagination } from "@/components/pagination";
import { StatCard } from "@/components/stat-card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/table";
import { ClearFilters, DateParam, SelectParam } from "@/components/url-filters";
import { formatDate, formatDateTime, startOfMonth, today as todayIn } from "@/lib/dates";
import { formatMoney, money } from "@/lib/money";
import { flatParams, readDate, readPage, readUuid, type SearchParams } from "@/lib/search-params";
import { cn, pluralize } from "@/lib/utils";

export async function DiscountsView({ sp, settings }: { sp: SearchParams; settings: ClinicSettings }) {
  const today = todayIn(settings.timezone);
  const from = readDate(sp, "from") ?? startOfMonth(today);
  const to = readDate(sp, "to") ?? today;
  const page = readPage(sp);
  const [{ rows, byAuthorizer, summary }, authorizers] = await Promise.all([
    listDiscountRegister({ from, to, authorizerId: readUuid(sp, "authorizer"), page }, settings.timezone),
    listDiscountAuthorizers(settings),
  ]);
  const currency = settings.currency;

  return (
    <>
      <div className="mb-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <StatCard
          label="Discounts given"
          value={formatMoney(summary.amount, currency)}
          hint={`${pluralize(summary.count - summary.superseded, "entry", "entries")} · ${formatDate(from)} – ${formatDate(to)}${summary.superseded ? ` · ${summary.superseded} replaced or voided, not counted` : ""}`}
        />
        <Card className="px-5 py-4">
          <p className="text-xs text-muted-foreground">Authorised by</p>
          {byAuthorizer.length === 0 ? (
            <p className="mt-2 text-[13px] text-muted-foreground">No discounts in this period.</p>
          ) : (
            <ul className="mt-2 space-y-1 text-[13px]">
              {byAuthorizer.map((a) => (
                <li key={a.name} className="flex justify-between gap-3">
                  <span>{a.name}</span>
                  <span className="font-medium tabular-nums">
                    {formatMoney(a.amount, currency)} <span className="font-normal text-muted-foreground">({a.count})</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-border p-4">
          <SelectParam name="authorizer" placeholder="Anyone authorising" options={authorizers.map((a) => ({ value: a.id, label: a.fullName }))} />
          <DateParam name="from" label="From" />
          <DateParam name="to" label="to" />
          <ClearFilters keys={["authorizer", "from", "to"]} />
        </div>
        {rows.length === 0 ? (
          <EmptyState icon={BadgePercent} title="No discounts found" description="No discount was given in this period with the current filters." />
        ) : (
          <>
            <Table>
              <THead>
                <tr>
                  <TH>Date</TH>
                  <TH>Invoice</TH>
                  <TH>Patient</TH>
                  <TH>Applied to</TH>
                  <TH className="text-right">Amount</TH>
                  <TH>Reason</TH>
                  <TH>Authorised by</TH>
                </tr>
              </THead>
              <TBody>
                {rows.map((d) => {
                  const inactive = !!d.supersededAt || d.invoiceStatus === "void";
                  return (
                    <TR key={d.id} className={cn(inactive && "opacity-60")}>
                      <TD className="whitespace-nowrap text-muted-foreground">
                        {formatDateTime(d.createdAt, settings.timezone)}
                        {d.createdByName && <span className="block text-xs">by {d.createdByName}</span>}
                      </TD>
                      <TD>
                        <Link href={`/billing/invoices/${d.invoiceId}`} className="font-mono text-[13px] text-brand hover:underline">
                          {d.invoiceNumber}
                        </Link>
                        {inactive && <span className="block text-xs text-muted-foreground">{d.invoiceStatus === "void" ? "Invoice void" : "Replaced by a correction"}</span>}
                      </TD>
                      <TD>
                        <Link href={`/patients/${d.patientId}?tab=billing`} className="font-medium hover:text-brand">
                          {d.patientName}
                        </Link>
                        <span className="block whitespace-nowrap font-mono text-xs text-muted-foreground">{d.patientCode}</span>
                      </TD>
                      <TD className="max-w-[220px]">
                        <span className="block truncate">{d.description ?? (d.scope === "invoice" ? "Invoice discount" : "Item")}</span>
                        <span className="text-xs text-muted-foreground">{d.scope === "invoice" ? "Whole invoice" : "Item"}</span>
                      </TD>
                      <TD className="whitespace-nowrap text-right tabular-nums">
                        {formatMoney(d.amount, currency)}
                        {d.kind === "percent" && <span className="block text-xs text-muted-foreground">{money(d.value).toString()}%</span>}
                      </TD>
                      <TD className="max-w-[240px] text-muted-foreground">{d.reason}</TD>
                      <TD className="whitespace-nowrap">{d.authorizedByName}</TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
            <Pagination page={page} pageSize={DISCOUNTS_PAGE_SIZE} total={summary.count} params={flatParams(sp)} basePath="/billing" />
          </>
        )}
      </Card>
    </>
  );
}
