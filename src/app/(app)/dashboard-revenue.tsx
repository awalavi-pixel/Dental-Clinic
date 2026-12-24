import Link from "@/components/link";
import { ArrowRight } from "lucide-react";
import { collectionsByMethod, financeByPeriod, financialSummary, revenueByTreatment, type FinancialSummary } from "@/server/services/finance-analytics";
import { collectionProgress, financeTable } from "@/server/services/reports";
import type { ClinicSettings } from "@/server/services/settings";
import { Alert } from "@/components/alert";
import { RankedBars } from "@/components/charts/ranked-bars";
import { TrendCard } from "@/components/charts/trend-card";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { GranularityPicker, RangePicker } from "@/components/url-filters";
import { formatRange, type DateRange, type DateString } from "@/lib/dates";
import { paymentMethodLabels, treatmentCategoryLabels } from "@/lib/labels";
import { formatCompact, formatMoney, formatPercent, money, sum } from "@/lib/money";
import { granularityOptions, lastTwelveMonths, rangePresets, rangeProblem, readGranularity, readRange, type Granularity } from "@/lib/reports";
import type { SearchParams } from "@/lib/search-params";

const EVERY: Record<Granularity, string> = { day: "per day", week: "per week", month: "per month", year: "per year" };

/** Revenue over a period of choice: its course, how much of it is paid, and where it comes from. */
export async function RevenueSection({ sp, settings, today }: { sp: SearchParams; settings: ClinicSettings; today: DateString }) {
  const range = readRange(sp, lastTwelveMonths(today));
  const problem = rangeProblem(range);
  return (
    <section aria-labelledby="revenue-heading">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="revenue-heading" className="text-base font-semibold tracking-tight">
            Revenue
          </h2>
          {!problem && <p className="mt-0.5 text-[13px] text-muted-foreground">{formatRange(range)}</p>}
        </div>
        <RangePicker value={range} presets={rangePresets(today)} />
      </div>
      {problem ? (
        <Alert variant="warning" title={problem}>
          Choose other dates above.
        </Alert>
      ) : (
        <RevenueCharts range={range} granularity={readGranularity(sp, range)} settings={settings} />
      )}
    </section>
  );
}

async function RevenueCharts({ range, granularity, settings }: { range: DateRange; granularity: Granularity; settings: ClinicSettings }) {
  const { currency, timezone } = settings;
  const [periods, summary, treatments, methods] = await Promise.all([
    financeByPeriod(range, granularity, timezone),
    financialSummary(range, timezone),
    revenueByTreatment(range),
    collectionsByMethod(range, timezone),
  ]);

  const byCategory = [...Map.groupBy(treatments, (t) => t.category)]
    .map(([category, rows]) => ({ label: treatmentCategoryLabels[category], amount: sum(rows.map((r) => r.amount)) }))
    .sort((a, b) => b.amount.comparedTo(a.amount));
  const byMethod = methods.map((m) => ({ label: paymentMethodLabels[m.method], amount: money(m.amount) }));

  return (
    <div className="grid gap-6 xl:grid-cols-3">
      <div className="xl:col-span-2">
        <TrendCard
          title="Billed and collected"
          description={`In ${currency}, ${EVERY[granularity]}`}
          table={financeTable("Billed and collected", periods)}
          labels={periods.map((p) => p.label)}
          series={[
            { column: 1, color: "var(--series-1)" },
            { column: 3, color: "var(--series-2)" },
          ]}
          currency={currency}
          controls={<GranularityPicker value={granularity} options={granularityOptions(range)} />}
          emptyText="Nothing was billed or collected in this period."
          height={300}
        />
      </div>
      <div className="space-y-6">
        <CollectedVsOutstanding summary={summary} currency={currency} />
        <Card>
          <Tabs defaultValue="category">
            <CardHeader>
              <TabsList aria-label="Revenue by" className="w-full">
                <TabsTrigger value="category" className="flex-1">
                  By treatment
                </TabsTrigger>
                <TabsTrigger value="method" className="flex-1">
                  By payment method
                </TabsTrigger>
              </TabsList>
            </CardHeader>
            <TabsContent value="category">
              <Breakdown parts={byCategory} currency={currency} caption={`Billed per treatment category, in ${currency}`} series={1} emptyText="Nothing was billed in this period." />
            </TabsContent>
            <TabsContent value="method">
              <Breakdown parts={byMethod} currency={currency} caption={`Collected per payment method, in ${currency}`} series={2} emptyText="No payments were received in this period." />
            </TabsContent>
          </Tabs>
          <CardFooter>
            <Link href={`/reports?tab=financial&from=${range.from}&to=${range.to}`} className="inline-flex items-center gap-1 text-[13px] font-medium text-brand hover:underline">
              Full financial report <ArrowRight className="size-3.5" />
            </Link>
          </CardFooter>
        </Card>
      </div>
    </div>
  );
}

type Part = { label: string; amount: ReturnType<typeof money> };
const PARTS_SHOWN = 5;

/** Parts of the revenue, largest first; the smallest ones are added up in one last row. */
function Breakdown({ parts, currency, caption, series, emptyText }: { parts: Part[]; currency: string; caption: string; series: 1 | 2; emptyText: string }) {
  const rest = parts.slice(PARTS_SHOWN);
  const shown = rest.length > 1 ? [...parts.slice(0, PARTS_SHOWN), { label: `${rest.length} more`, amount: sum(rest.map((p) => p.amount)) }] : parts;
  return (
    <CardContent className="pt-3">
      <p className="mb-1 text-xs text-muted-foreground">{caption}</p>
      {parts.length ? (
        <RankedBars items={shown.map((p) => ({ label: p.label, value: p.amount.toNumber(), display: formatCompact(p.amount), exact: formatMoney(p.amount, currency) }))} series={series} />
      ) : (
        <p className="py-6 text-center text-[13px] text-muted-foreground">{emptyText}</p>
      )}
    </CardContent>
  );
}

/** How much of what was billed in the period has been paid by now, and how much is still owed. */
function CollectedVsOutstanding({ summary, currency }: { summary: FinancialSummary; currency: string }) {
  const { billed, paid, unpaid, share } = collectionProgress(summary);
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Collected and outstanding</CardTitle>
          <CardDescription>{share === null ? "Nothing was billed in this period." : `Of the ${formatMoney(billed, currency)} billed in this period`}</CardDescription>
        </div>
      </CardHeader>
      {share !== null && (
        <CardContent>
          <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full" role="img" aria-label={`${formatPercent(share)} paid, ${formatPercent(1 - share)} still owed`}>
            {share > 0 && <span className="bg-series-2" style={{ width: `${share * 100}%` }} />}
            {share < 1 && <span className="flex-1 bg-chart-deemph" />}
          </div>
          <dl className="mt-3 space-y-1.5 text-[13px]">
            <MeterLine swatch="bg-series-2" label="Paid" amount={formatMoney(paid, currency)} share={share} />
            <MeterLine swatch="bg-chart-deemph" label="Still owed" amount={formatMoney(unpaid, currency)} share={1 - share} />
          </dl>
        </CardContent>
      )}
    </Card>
  );
}

function MeterLine({ swatch, label, amount, share }: { swatch: string; label: string; amount: string; share: number }) {
  return (
    <div className="flex items-center gap-2">
      <span className={`size-2.5 rounded-full ${swatch}`} aria-hidden />
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="ml-auto tabular-nums">
        <span className="font-medium">{amount}</span> <span className="text-muted-foreground">({formatPercent(share)})</span>
      </dd>
    </div>
  );
}
