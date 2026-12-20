import Link from "next/link";
import type { Metadata } from "next";
import { Stethoscope } from "lucide-react";
import { can, getSettings, requireUser } from "@/server/auth";
import { listTreatmentRecords, RECORDS_PAGE_SIZE } from "@/server/services/clinical";
import { listDentists } from "@/server/services/patients";
import { listTreatmentOptions } from "@/server/services/treatments";
import { PageHeader } from "@/components/page-header";
import { NoAccess } from "@/components/no-access";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/empty-state";
import { Pagination } from "@/components/pagination";
import { Table, TBody, TD, TH, THead, TR } from "@/components/table";
import { ClearFilters, DateParam, SearchParamInput, SelectParam } from "@/components/url-filters";
import { formatDate, startOfMonth, today as todayIn } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { treatmentRecordStatusMeta } from "@/lib/labels";
import { flatParams, readDate, readEnum, readPage, readParam, readUuid } from "@/lib/search-params";
import { formatTeeth, type ToothNotation } from "@/lib/teeth";
import { TreatmentTabs } from "./treatment-tabs";

export const metadata: Metadata = { title: "Treatments" };

export default async function TreatmentsPage({ searchParams }: PageProps<"/treatments">) {
  const user = await requireUser();
  if (!can(user, "medical.view")) return <NoAccess what="treatment records" />;
  const [settings, sp, dentists, treatments] = await Promise.all([getSettings(), searchParams, listDentists(), listTreatmentOptions()]);
  const today = todayIn(settings.timezone);
  const from = readDate(sp, "from") ?? (readParam(sp, "q") ? undefined : startOfMonth(today));
  const to = readDate(sp, "to");
  const page = readPage(sp);
  const { rows, summary } = await listTreatmentRecords(
    {
      q: readParam(sp, "q")?.slice(0, 100),
      from,
      to,
      dentistId: readUuid(sp, "dentist"),
      treatmentId: readUuid(sp, "treatment"),
      status: readEnum(sp, "status", ["completed", "in_progress"] as const),
      page,
    },
    { today, timeZone: settings.timezone },
  );
  const notation = settings.toothNumbering as ToothNotation;
  const billing = can(user, "billing.view");
  const period = from ? `${formatDate(from)} – ${formatDate(to ?? today)}` : "All dates";

  return (
    <>
      <PageHeader
        title="Treatments"
        description={period}
        actions={
          can(user, "clinical.write") && (
            <Button variant="brand" asChild>
              <Link href="/treatments/record">
                <Stethoscope /> Record treatment
              </Link>
            </Button>
          )
        }
      />
      <TreatmentTabs active="records" canManageCatalogue={can(user, "settings.manage")} />

      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Summary label="Treatments recorded" value={String(summary.total)} />
        <Summary label="Patients treated" value={String(summary.patients)} />
        <Summary label="Still in progress" value={String(summary.inProgress)} />
        {billing ? <Summary label="Treatment value (before discounts)" value={formatMoney(summary.value, settings.currency)} /> : <Summary label="Completed" value={String(summary.completed)} />}
      </div>

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-2 border-b border-border p-4 lg:flex-row lg:items-center">
          <SearchParamInput placeholder="Patient or treatment" className="lg:max-w-xs" />
          <div className="flex flex-wrap items-center gap-2">
            <SelectParam name="treatment" placeholder="All treatments" options={treatments.map((t) => ({ value: t.id, label: t.name }))} />
            <SelectParam name="dentist" placeholder="All dentists" options={dentists.map((d) => ({ value: d.id, label: d.fullName }))} />
            <SelectParam
              name="status"
              placeholder="Any status"
              options={[
                { value: "completed", label: "Completed" },
                { value: "in_progress", label: "In progress" },
              ]}
            />
            <DateParam name="from" label="From" />
            <DateParam name="to" label="to" />
            <ClearFilters keys={["q", "treatment", "dentist", "status", "from", "to"]} />
          </div>
        </div>
        {rows.length === 0 ? (
          <EmptyState icon={Stethoscope} title="No treatments found" description="Nothing was recorded for this period with the current filters." />
        ) : (
          <>
            <Table>
              <THead>
                <tr>
                  <TH>Date</TH>
                  <TH>Patient</TH>
                  <TH>Treatment</TH>
                  <TH>Dentist</TH>
                  <TH>Status</TH>
                  {billing && <TH className="text-right">Value</TH>}
                  {billing && <TH>Invoice</TH>}
                </tr>
              </THead>
              <TBody>
                {rows.map((r) => (
                  <TR key={r.id}>
                    <TD className="whitespace-nowrap text-muted-foreground">{formatDate(r.performedOn)}</TD>
                    <TD>
                      <Link href={`/patients/${r.patientId}?tab=visits`} className="font-medium hover:text-brand">
                        {r.patientName}
                      </Link>
                      <span className="block whitespace-nowrap font-mono text-xs text-muted-foreground">{r.patientCode}</span>
                    </TD>
                    <TD>
                      <span className="font-medium">{r.treatmentName}</span>
                      {r.toothNumbers.length > 0 && (
                        <Badge tone="blue" className="ml-2">
                          {formatTeeth(r.toothNumbers, notation)}
                        </Badge>
                      )}
                    </TD>
                    <TD className="whitespace-nowrap">{r.dentistName}</TD>
                    <TD>
                      <StatusBadge meta={treatmentRecordStatusMeta} value={r.status} />
                    </TD>
                    {billing && <TD className="whitespace-nowrap text-right tabular-nums">{formatMoney(r.cost, settings.currency)}</TD>}
                    {billing && (
                      <TD>
                        {r.invoice ? (
                          <Link href={`/billing/invoices/${r.invoice.id}`} className="text-xs font-medium text-brand hover:underline">
                            {r.invoice.number}
                          </Link>
                        ) : (
                          <Badge tone="amber">Not invoiced</Badge>
                        )}
                      </TD>
                    )}
                  </TR>
                ))}
              </TBody>
            </Table>
            <Pagination page={page} pageSize={RECORDS_PAGE_SIZE} total={summary.total} params={flatParams(sp)} basePath="/treatments" />
          </>
        )}
      </Card>
    </>
  );
}

function Summary({ label, value }: { label: string; value: string }) {
  return (
    <Card className="px-5 py-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
    </Card>
  );
}
