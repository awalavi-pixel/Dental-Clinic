import Link from "next/link";
import { FileText } from "lucide-react";
import { INVOICES_PAGE_SIZE, listInvoices } from "@/server/services/billing-reads";
import { listDentists } from "@/server/services/patients";
import type { ClinicSettings } from "@/server/services/settings";
import { Card } from "@/components/ui/card";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/empty-state";
import { Pagination } from "@/components/pagination";
import { StatCard } from "@/components/stat-card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/table";
import { ClearFilters, DateParam, SearchParamInput, SelectParam } from "@/components/url-filters";
import { INVOICE_FILTERS } from "@/lib/billing";
import { formatDate, startOfMonth, today as todayIn } from "@/lib/dates";
import { formatMoney, money } from "@/lib/money";
import { invoiceStatusMeta } from "@/lib/labels";
import { flatParams, readDate, readEnum, readPage, readParam, readUuid, type SearchParams } from "@/lib/search-params";
import { pluralize } from "@/lib/utils";

const STATUS_OPTIONS = [
  { value: "open", label: "Open (balance due)" },
  { value: "overdue", label: "Overdue" },
  { value: "unpaid", label: "Unpaid" },
  { value: "partially_paid", label: "Partially paid" },
  { value: "paid", label: "Paid" },
  { value: "void", label: "Void" },
];

export async function InvoicesView({ sp, settings }: { sp: SearchParams; settings: ClinicSettings }) {
  const today = todayIn(settings.timezone);
  const q = readParam(sp, "q")?.slice(0, 100);
  const status = readEnum(sp, "status", INVOICE_FILTERS);
  // Searching or looking for open balances spans all dates; otherwise the list starts at this month.
  const allDates = !!q || status === "open" || status === "overdue";
  const from = readDate(sp, "from") ?? (allDates ? undefined : startOfMonth(today));
  const to = readDate(sp, "to");
  const page = readPage(sp);
  const [{ rows, summary }, dentists] = await Promise.all([
    listInvoices({ q, status, from, to, dentistId: readUuid(sp, "dentist"), page }, today),
    listDentists(),
  ]);
  const currency = settings.currency;
  const period = from ? `${formatDate(from)} – ${formatDate(to ?? today)}` : to ? `Up to ${formatDate(to)}` : "All dates";

  return (
    <>
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Billed" value={formatMoney(summary.billed, currency)} hint={`${pluralize(summary.count - summary.voided, "invoice")} · ${period}`} />
        <StatCard label="Paid on these invoices" value={formatMoney(summary.paid, currency)} tone={money(summary.paid).greaterThan(0) ? "green" : undefined} />
        <StatCard label="Outstanding" value={formatMoney(summary.outstanding, currency)} tone={money(summary.outstanding).greaterThan(0) ? "red" : undefined} />
        <StatCard label="Discounts given" value={formatMoney(summary.discounts, currency)} hint={summary.voided ? `${pluralize(summary.voided, "void invoice")} not counted` : undefined} />
      </div>

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-2 border-b border-border p-4 2xl:flex-row 2xl:items-center">
          <SearchParamInput placeholder="Invoice no., receipt, patient or phone" className="2xl:max-w-xs" />
          <div className="flex flex-wrap items-center gap-2">
            <SelectParam name="status" placeholder="Any status" options={STATUS_OPTIONS} />
            <SelectParam name="dentist" placeholder="All dentists" options={dentists.map((d) => ({ value: d.id, label: d.fullName }))} />
            <DateParam name="from" label="From" />
            <DateParam name="to" label="to" />
            <ClearFilters keys={["q", "status", "dentist", "from", "to"]} />
          </div>
        </div>
        {rows.length === 0 ? (
          <EmptyState icon={FileText} title="No invoices found" description="No invoice matches the current filters." />
        ) : (
          <>
            <Table>
              <THead>
                <tr>
                  <TH>Invoice</TH>
                  <TH>Date</TH>
                  <TH>Patient</TH>
                  <TH>Dentist</TH>
                  <TH className="text-right">Total</TH>
                  <TH className="text-right">Paid</TH>
                  <TH className="text-right">Balance</TH>
                </tr>
              </THead>
              <TBody>
                {rows.map((r) => {
                  const overdue = r.status !== "void" && money(r.balance).greaterThan(0) && !!r.dueDate && r.dueDate < today;
                  return (
                    <TR key={r.id}>
                      <TD className="max-w-[220px]">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Link href={`/billing/invoices/${r.id}`} className="whitespace-nowrap font-mono text-[13px] font-medium text-brand hover:underline">
                            {r.invoiceNumber}
                          </Link>
                          <StatusBadge meta={invoiceStatusMeta} value={r.status} />
                          {overdue && <Badge tone="red">Overdue</Badge>}
                        </div>
                        {r.items && <span className="block truncate text-xs text-muted-foreground">{r.items}</span>}
                      </TD>
                      <TD className="whitespace-nowrap text-muted-foreground">
                        {formatDate(r.issueDate)}
                        {r.dueDate && <span className={`block text-xs ${overdue ? "text-danger" : ""}`}>Due {formatDate(r.dueDate)}</span>}
                      </TD>
                      <TD className="whitespace-nowrap">
                        <Link href={`/patients/${r.patientId}?tab=billing`} className="font-medium hover:text-brand">
                          {r.patientName}
                        </Link>
                        <span className="block font-mono text-xs text-muted-foreground">{r.patientCode}</span>
                      </TD>
                      <TD className="whitespace-nowrap text-muted-foreground">{r.dentistName ?? "—"}</TD>
                      <TD className="whitespace-nowrap text-right tabular-nums">{formatMoney(r.total, currency)}</TD>
                      <TD className="whitespace-nowrap text-right tabular-nums text-muted-foreground">{formatMoney(r.amountPaid, currency)}</TD>
                      <TD className={`whitespace-nowrap text-right font-medium tabular-nums ${r.status !== "void" && money(r.balance).greaterThan(0) ? "text-danger" : ""}`}>
                        {r.status === "void" ? "—" : formatMoney(r.balance, currency)}
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
            <Pagination page={page} pageSize={INVOICES_PAGE_SIZE} total={summary.count} params={flatParams(sp)} basePath="/billing" />
          </>
        )}
      </Card>
    </>
  );
}
