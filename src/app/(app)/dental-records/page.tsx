import Link from "@/components/link";
import type { Metadata } from "next";
import { ClipboardList } from "lucide-react";
import { can, getSettings, requireUser } from "@/server/auth";
import { CHART_CHANGES_PAGE_SIZE, listChartChanges } from "@/server/services/dental-chart";
import { PageHeader } from "@/components/page-header";
import { NoAccess } from "@/components/no-access";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/empty-state";
import { Pagination } from "@/components/pagination";
import { Table, TBody, TD, TH, THead, TR } from "@/components/table";
import { ClearFilters, DateParam, SearchParamInput, SelectParam } from "@/components/url-filters";
import { formatDateTime } from "@/lib/dates";
import { toothConditionMeta } from "@/lib/labels";
import { flatParams, readDate, readEnum, readPage, readParam } from "@/lib/search-params";
import { formatSurfaces, TOOTH_CONDITIONS, toothLabel, type ToothNotation } from "@/lib/teeth";
import { OpenChart } from "./open-chart";

export const metadata: Metadata = { title: "Dental records" };

function conditionLabel(c: string | null) {
  return c ? (toothConditionMeta[c]?.label ?? c) : "Not recorded";
}

export default async function DentalRecordsPage({ searchParams }: PageProps<"/dental-records">) {
  const user = await requireUser();
  if (!can(user, "medical.view")) return <NoAccess what="dental records" />;
  const [settings, sp] = await Promise.all([getSettings(), searchParams]);
  const page = readPage(sp);
  const { rows, total } = await listChartChanges(
    {
      q: readParam(sp, "q")?.slice(0, 100),
      from: readDate(sp, "from"),
      to: readDate(sp, "to"),
      condition: readEnum(sp, "condition", TOOTH_CONDITIONS),
      page,
    },
    user,
    settings.timezone,
  );
  const notation = settings.toothNumbering as ToothNotation;
  const filtered = ["q", "condition", "from", "to"].some((key) => readParam(sp, key));

  return (
    <>
      <PageHeader title="Dental records" description={`Every dental chart entry ${can(user, "records.all") ? "across the clinic" : "of your patients"}. Entries are permanent; corrections are added as new entries.`} />
      <Card className="mb-6">
        <CardContent className="pt-5">
          <OpenChart />
        </CardContent>
      </Card>
      <Card className="overflow-hidden">
        <div className="flex flex-col gap-2 border-b border-border p-4 lg:flex-row lg:items-center">
          <SearchParamInput placeholder="Patient name, ID or phone" className="lg:max-w-xs" />
          <div className="flex flex-wrap items-center gap-2">
            <SelectParam name="condition" placeholder="Any condition" options={TOOTH_CONDITIONS.map((c) => ({ value: c, label: toothConditionMeta[c].label }))} />
            <DateParam name="from" label="From" />
            <DateParam name="to" label="to" />
            <ClearFilters keys={["q", "condition", "from", "to"]} />
          </div>
        </div>
        {rows.length === 0 ? (
          <EmptyState
            icon={ClipboardList}
            title={filtered ? "No chart entries match" : "No chart entries yet"}
            description={filtered ? "Try another search or clear the filters." : "Chart entries appear here as dentists record findings and treatments."}
          />
        ) : (
          <>
            <Table>
              <THead>
                <tr>
                  <TH>Recorded</TH>
                  <TH>Patient</TH>
                  <TH>Tooth</TH>
                  <TH>Change</TH>
                  <TH>Source</TH>
                  <TH>By</TH>
                </tr>
              </THead>
              <TBody>
                {rows.map((r) => (
                  <TR key={r.id}>
                    <TD className="whitespace-nowrap text-muted-foreground">{formatDateTime(r.recordedAt, settings.timezone)}</TD>
                    <TD>
                      <Link href={`/patients/${r.patientId}?tab=chart`} className="font-medium hover:text-brand">
                        {r.patientName}
                      </Link>
                      <span className="block whitespace-nowrap font-mono text-xs text-muted-foreground">{r.patientCode}</span>
                    </TD>
                    <TD className="font-semibold tabular-nums">{toothLabel(r.tooth, notation)}</TD>
                    <TD className="whitespace-nowrap">
                      <span className="text-muted-foreground">{conditionLabel(r.previousCondition)}</span> → <span className="font-medium">{conditionLabel(r.condition)}</span>
                      {r.surfaces.length > 0 && <span className="ml-1 text-muted-foreground">({formatSurfaces(r.surfaces)})</span>}
                    </TD>
                    <TD className="text-muted-foreground">{r.treatmentName ?? (r.notes ? `Chart entry — ${r.notes}` : "Chart entry")}</TD>
                    <TD className="whitespace-nowrap text-muted-foreground">{r.recordedBy}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
            <Pagination page={page} pageSize={CHART_CHANGES_PAGE_SIZE} total={total} params={flatParams(sp)} basePath="/dental-records" />
          </>
        )}
      </Card>
    </>
  );
}
