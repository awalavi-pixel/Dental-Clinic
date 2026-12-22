import type { Metadata } from "next";
import { getSettings, requireUser } from "@/server/auth";
import { Alert } from "@/components/alert";
import { LinkTabs } from "@/components/link-tabs";
import { NoAccess } from "@/components/no-access";
import { PageHeader } from "@/components/page-header";
import { DayPicker, RangePicker } from "@/components/url-filters";
import { formatRange, today as todayIn } from "@/lib/dates";
import { canOpenReport, monthToDate, previousRange, rangePresets, rangeProblem, readGranularity, readRange, REPORT_KEYS, REPORTS, type ReportKey } from "@/lib/reports";
import { readDate, readEnum } from "@/lib/search-params";
import { ClosingView } from "./closing-view";
import { ExportMenu } from "./export-menu";
import { FinancialView, OperationsView, PatientsView } from "./report-views";

export const metadata: Metadata = { title: "Reports & analytics" };

const DESCRIPTIONS: Record<ReportKey, string> = {
  financial: "What was billed, collected, spent and is still owed.",
  patients: "Who comes to the clinic, how they found it and whether they return.",
  operations: "Appointments, treatments and each dentist's work.",
  closing: "One day's totals and its cash count.",
};

const VIEWS = { financial: FinancialView, patients: PatientsView, operations: OperationsView };

export default async function ReportsPage({ searchParams }: PageProps<"/reports">) {
  const user = await requireUser();
  const available = REPORT_KEYS.filter((r) => canOpenReport(user, r));
  if (!available.length) return <NoAccess what="reports" />;
  const [settings, sp] = await Promise.all([getSettings(), searchParams]);
  const today = todayIn(settings.timezone);
  const tab = readEnum(sp, "tab", available) ?? available[0];

  const day = readDate(sp, "date") ?? today;
  const range = tab === "closing" ? { from: day, to: day } : readRange(sp, monthToDate(today));
  const problem = tab === "closing" ? (day > today ? "This day has not come yet." : null) : rangeProblem(range);
  // The period carries over between the reports that use one.
  const dates = readDate(sp, "from") || readDate(sp, "to") ? `&from=${range.from}&to=${range.to}` : "";

  const View = tab === "closing" ? null : VIEWS[tab];
  const granularity = problem ? "day" : readGranularity(sp, range);
  return (
    <>
      <PageHeader title="Reports & analytics" description={DESCRIPTIONS[tab]} actions={!problem && <ExportMenu report={tab} range={range} granularity={granularity} />} />
      <LinkTabs className="mb-6" active={tab} tabs={available.map((r) => ({ key: r, label: REPORTS[r].label, href: `/reports?tab=${r}${r === "closing" ? "" : dates}` }))} />
      <div className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-2">
        {tab === "closing" ? <DayPicker value={day} max={today} /> : <RangePicker value={range} presets={rangePresets(today)} />}
        {tab !== "closing" && !problem && <p className="text-[13px] text-muted-foreground">Compared with {formatRange(previousRange(range))}</p>}
      </div>
      {problem ? (
        <Alert variant="warning" title={problem}>
          Choose other dates above.
        </Alert>
      ) : View ? (
        <View range={range} granularity={granularity} settings={settings} user={user} />
      ) : (
        <ClosingView day={day} today={today} settings={settings} user={user} />
      )}
    </>
  );
}
