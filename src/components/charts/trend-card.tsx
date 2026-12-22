"use client";
import { CartesianGrid, Line, LineChart, Tooltip, XAxis, YAxis, type DotItemDotProps, type TooltipContentProps } from "recharts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ReportTableView } from "@/components/report-table";
import { formatCompact } from "@/lib/money";
import { formatCell, type ReportTable } from "@/lib/reports";

/** A column of the table drawn as a line; `color` is one of the --series-N tokens, in categorical order. */
export type TrendSeries = { column: number; color: string };
type PlottedSeries = { name: string; color: string };
/** One period: `label` on the axis, `title` in the tooltip, then one value per series (plotted, and formatted for display). */
type TrendRow = { label: string; title: string; values: number[]; display: string[] };

/**
 * A report table of periods as lines: a legend for two or more series, values at the line ends when they
 * sit apart, a crosshair tooltip, and the whole table one click away. `labels` name the periods on the axis.
 * The chart is `height` pixels tall, or taller when the card is stretched beside a longer one.
 */
export function TrendCard({
  title,
  description,
  table,
  labels,
  series: columns,
  currency,
  emptyText,
  controls,
  height = 260,
}: {
  title: string;
  description: string;
  table: ReportTable;
  labels: string[];
  series: TrendSeries[];
  currency: string;
  emptyText: string;
  /** Extra controls beside the chart/table switch, e.g. the length of the periods. */
  controls?: React.ReactNode;
  height?: number;
}) {
  const series: PlottedSeries[] = columns.map((s) => ({ name: table.columns[s.column].label, color: s.color }));
  const rows: TrendRow[] = table.rows.map((row, i) => ({
    label: labels[i],
    title: String(row.cells[0]),
    values: columns.map((s) => Number(row.cells[s.column])),
    display: columns.map((s) => formatCell(row.cells[s.column], table.columns[s.column].kind, currency)),
  }));
  const max = Math.max(0, ...rows.flatMap((r) => r.values));
  const empty = max === 0;
  const ticks = niceTicks(max);
  const always = ticks[ticks.length - 1] >= 10_000;
  const last = rows.length - 1;
  const ends = rows.length ? rows[last].values : [];
  // End labels only when every pair of line ends is clearly apart; otherwise the legend and tooltip carry the values.
  const labelEnds = ends.every((v, i) => ends.every((w, j) => i === j || Math.abs(v - w) >= max * 0.12));

  return (
    <Card className="h-full">
      <Tabs defaultValue="chart" className="flex h-full flex-col">
        <CardHeader className="flex-wrap">
          <div>
            <CardTitle>{title}</CardTitle>
            <CardDescription>{description}</CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {controls}
            {!empty && (
              <TabsList aria-label="Show as">
                <TabsTrigger value="chart">Chart</TabsTrigger>
                <TabsTrigger value="table">Table</TabsTrigger>
              </TabsList>
            )}
          </div>
        </CardHeader>
        {empty ? (
          <CardContent className="flex flex-1 flex-col">
            <p className="grid flex-1 place-items-center rounded-lg border border-dashed border-border text-[13px] text-muted-foreground" style={{ minHeight: height }}>
              {emptyText}
            </p>
          </CardContent>
        ) : (
          <>
            <TabsContent value="chart" className="flex-1">
              <CardContent className="flex h-full flex-col tabular-nums">
                {series.length > 1 && (
                  <ul className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    {series.map((s) => (
                      <li key={s.name} className="inline-flex items-center gap-1.5">
                        <span className="h-0.5 w-3.5 rounded-full" style={{ backgroundColor: s.color }} />
                        {s.name}
                      </li>
                    ))}
                  </ul>
                )}
                <div className="relative flex-1" style={{ minHeight: height }}>
                  <LineChart responsive data={rows} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} margin={{ top: 8, right: labelEnds ? 44 : 8, bottom: 0, left: 0 }}>
                    <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
                    <XAxis
                      dataKey="label"
                      tickLine={false}
                      axisLine={{ stroke: "var(--chart-axis)" }}
                      tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
                      tickMargin={8}
                      interval="equidistantPreserveEnd"
                    />
                    <YAxis
                      width="auto"
                      tickLine={false}
                      axisLine={false}
                      domain={[0, ticks[ticks.length - 1]]}
                      ticks={ticks}
                      tick={{ fill: "var(--muted-foreground)", fontSize: 12 }}
                      tickFormatter={(v: number) => formatCompact(v, { always })}
                    />
                    <Tooltip
                      content={(props) => <TrendTooltip {...props} series={series} />}
                      cursor={{ stroke: "var(--chart-axis)", strokeWidth: 1 }}
                      isAnimationActive={false}
                    />
                    {series.map((s, i) => (
                      <Line
                        key={s.name}
                        type="monotone"
                        name={s.name}
                        dataKey={(r: TrendRow) => r.values[i]}
                        stroke={s.color}
                        strokeWidth={2}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        dot={(p: DotItemDotProps) =>
                          p.index === last && p.cx !== undefined && p.cy !== undefined ? (
                            <g key={`end-${s.name}`}>
                              <circle cx={p.cx} cy={p.cy} r={4} fill={s.color} stroke="var(--card)" strokeWidth={2} />
                              {labelEnds && (
                                <text x={p.cx + 9} y={p.cy} dy="0.32em" fontSize={12} fontWeight={500} fill="var(--foreground)">
                                  {formatCompact(rows[last].values[i])}
                                </text>
                              )}
                            </g>
                          ) : null
                        }
                        activeDot={{ r: 4, fill: s.color, stroke: "var(--card)", strokeWidth: 2 }}
                        animationDuration={600}
                      />
                    ))}
                  </LineChart>
                </div>
              </CardContent>
            </TabsContent>
            <TabsContent value="table" className="pb-2 pt-4">
              <ReportTableView table={table} currency={currency} />
            </TabsContent>
          </>
        )}
      </Tabs>
    </Card>
  );
}

/** Axis ticks from 0 in clean whole steps (1, 2, 2.5 or 5 × 10ⁿ), about four intervals up to the maximum. */
function niceTicks(max: number): number[] {
  const raw = Math.max(max / 4, 1);
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= raw && Number.isInteger(s))!;
  const top = Math.ceil(max / step) * step || step;
  return Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
}

/** Values lead and series names follow, each keyed by a short stroke of its line colour. */
function TrendTooltip({ active, payload, series }: TooltipContentProps & { series: PlottedSeries[] }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload as TrendRow;
  return (
    <div className="min-w-36 rounded-lg border border-border bg-popover px-3 py-2 text-xs shadow-pop">
      <p className="mb-1.5 text-muted-foreground">{row.title}</p>
      <ul className="space-y-1">
        {series.map((s, i) => (
          <li key={s.name} className="flex items-center gap-2">
            <span className="h-0.5 w-3 shrink-0 rounded-full" style={{ backgroundColor: s.color }} />
            <span className="font-semibold text-popover-foreground">{row.display[i]}</span>
            <span className="text-muted-foreground">{s.name}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
