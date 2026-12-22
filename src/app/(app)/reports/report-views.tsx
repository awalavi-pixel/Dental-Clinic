import type { CurrentUser } from "@/server/auth";
import { can } from "@/server/auth";
import { financialReport, operationsReport, patientsReport } from "@/server/services/reports";
import type { ClinicSettings } from "@/server/services/settings";
import { TrendCard } from "@/components/charts/trend-card";
import { canOpenPage } from "@/components/layout/nav-items";
import { MeasureTiles } from "@/components/measure-tiles";
import { ReportTableCard } from "@/components/report-table";
import { GranularityPicker } from "@/components/url-filters";
import type { DateRange } from "@/lib/dates";
import { granularityOptions, type Granularity, type Measure, type ReportTable } from "@/lib/reports";

type ViewProps = { range: DateRange; granularity: Granularity; settings: ClinicSettings; user: CurrentUser };

export const EVERY: Record<Granularity, string> = { day: "Per day", week: "Per week", month: "Per month", year: "Per year" };

/** Drops links to pages this person's role cannot open. */
export function openableLinks<T extends Record<string, ReportTable>>(user: CurrentUser, report: { measures: Measure[]; tables: T }) {
  const open = (href: string | undefined) => (href && canOpenPage(user.permissions, href) ? href : undefined);
  return {
    measures: report.measures.map((m) => ({ ...m, href: open(m.href) })),
    tables: Object.fromEntries(Object.entries(report.tables).map(([key, t]) => [key, { ...t, rows: t.rows.map((r) => ({ ...r, href: open(r.href) })) }])) as T,
  };
}

function Note({ children }: { children: React.ReactNode }) {
  return <p className="max-w-4xl text-[13px] text-muted-foreground">{children}</p>;
}

export async function FinancialView({ range, granularity, settings, user }: ViewProps) {
  const report = await financialReport(range, granularity, settings);
  const { measures, tables } = openableLinks(user, report);
  const { currency } = settings;
  return (
    <div className="space-y-6">
      <MeasureTiles measures={measures} currency={currency} className="xl:grid-cols-3" />
      <Note>{report.note}</Note>
      <TrendCard
        title="Billed and collected"
        description={`${EVERY[granularity]}, in ${currency}`}
        table={tables.byPeriod}
        labels={report.periods.map((p) => p.label)}
        series={[
          { column: 1, color: "var(--series-1)" },
          { column: 3, color: "var(--series-2)" },
        ]}
        currency={currency}
        controls={<GranularityPicker value={granularity} options={granularityOptions(range)} />}
        emptyText="Nothing was billed or collected in this period."
      />
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <div className="space-y-6">
          <ReportTableCard table={tables.treatmentRevenue} currency={currency} bars={2} emptyText="Nothing was billed in this period." />
          <ReportTableCard table={tables.expenseBreakdown} currency={currency} bars={2} emptyText="No expenses were recorded in this period." />
        </div>
        <div className="space-y-6">
          <ReportTableCard table={tables.dentistRevenue} currency={currency} bars={2} emptyText="Nothing was billed in this period." />
          <ReportTableCard table={tables.methodCollections} currency={currency} bars={2} emptyText="No payments were received in this period." />
          <ReportTableCard table={tables.outstanding} currency={currency} bars={2} emptyText="Every invoice is paid." />
          <ReportTableCard table={tables.lifetimeValue} currency={currency} emptyText="No patient has paid anything yet." />
        </div>
      </div>
    </div>
  );
}

export async function PatientsView({ range, granularity, settings, user }: ViewProps) {
  const report = await patientsReport(range, granularity, settings);
  const { measures, tables } = openableLinks(user, report);
  const { currency } = settings;
  return (
    <div className="space-y-6">
      <MeasureTiles measures={measures} currency={currency} className="xl:grid-cols-3" />
      <Note>{report.note}</Note>
      <TrendCard
        title="New and returning patients"
        description={EVERY[granularity]}
        table={tables.byPeriod}
        labels={report.periods.map((p) => p.label)}
        series={[
          { column: 1, color: "var(--series-1)" },
          { column: 2, color: "var(--series-2)" },
        ]}
        currency={currency}
        controls={<GranularityPicker value={granularity} options={granularityOptions(range)} />}
        emptyText="No patients were registered or seen in this period."
      />
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <ReportTableCard table={tables.popularTreatments} currency={currency} bars={2} emptyText="No treatments were recorded in this period." />
        <div className="space-y-6">
          <ReportTableCard table={tables.acquisition} currency={currency} bars={1} emptyText="No patients were registered in this period." />
          <ReportTableCard table={tables.referralTable} currency={currency} emptyText="No referrals were noted for patients registered in this period." />
        </div>
      </div>
    </div>
  );
}

export async function OperationsView({ range, granularity, settings, user }: ViewProps) {
  const report = await operationsReport(range, granularity, settings, { withMoney: can(user, "reports.financial") });
  const { measures, tables } = openableLinks(user, report);
  const { currency } = settings;
  return (
    <div className="space-y-6">
      <MeasureTiles measures={measures} currency={currency} className={measures.length === 8 ? "xl:grid-cols-4" : "xl:grid-cols-3"} />
      <TrendCard
        title="Appointments"
        description={`${EVERY[granularity]}. The gap between the lines is cancelled, missed or still open.`}
        table={tables.byPeriod}
        labels={report.periods.map((p) => p.label)}
        series={[
          { column: 1, color: "var(--series-1)" },
          { column: 2, color: "var(--series-2)" },
        ]}
        currency={currency}
        controls={<GranularityPicker value={granularity} options={granularityOptions(range)} />}
        emptyText="No appointments were booked in this period."
      />
      <ReportTableCard table={tables.dentistPerformance} currency={currency} emptyText="No dentist had appointments or treatments in this period." />
      <ReportTableCard table={tables.byWeekday} currency={currency} bars={1} emptyText="No appointments were booked in this period." />
    </div>
  );
}
