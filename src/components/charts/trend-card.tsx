"use client";
import { CartesianGrid, Line, LineChart, Tooltip, XAxis, YAxis, type DotItemDotProps, type TooltipContentProps } from "recharts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TBody, TD, TH, THead, TR } from "@/components/table";
import { formatCompact } from "@/lib/money";

/** A series in categorical order: `color` is one of the --series-N tokens. */
export type TrendSeries = { name: string; color: string };
/** One period: `label` on the axis, `title` in the tooltip and table, then one value per series (plotted, and formatted for display). */
export type TrendRow = { label: string; title: string; values: number[]; display: string[] };

/**
 * Change over time as lines: a legend for two or more series, values at the line ends when they sit
 * apart, a crosshair tooltip, and a table view of the same figures.
 */
export function TrendCard({
  title,
  description,
  series,
  rows,
  periodHeading,
  emptyText,
  height = 260,
}: {
  title: string;
  description: string;
  series: TrendSeries[];
  rows: TrendRow[];
  periodHeading: string;
  emptyText: string;
  height?: number;
}) {
  const max = Math.max(0, ...rows.flatMap((r) => r.values));
  const empty = max === 0;
  const ticks = niceTicks(max);
  const always = ticks[ticks.length - 1] >= 10_000;
  const last = rows.length - 1;
  const ends = rows.length ? rows[last].values : [];
  // End labels only when every pair of line ends is clearly apart; otherwise the legend and tooltip carry the values.
  const labelEnds = ends.every((v, i) => ends.every((w, j) => i === j || Math.abs(v - w) >= max * 0.12));

  return (
    <Card>
      <Tabs defaultValue="chart">
        <CardHeader>
          <div>
            <CardTitle>{title}</CardTitle>
            <CardDescription>{description}</CardDescription>
          </div>
          {!empty && (
            <TabsList aria-label="Show as">
              <TabsTrigger value="chart">Chart</TabsTrigger>
              <TabsTrigger value="table">Table</TabsTrigger>
            </TabsList>
          )}
        </CardHeader>
        {empty ? (
          <CardContent>
            <p className="grid place-items-center rounded-lg border border-dashed border-border text-[13px] text-muted-foreground" style={{ height }}>
              {emptyText}
            </p>
          </CardContent>
        ) : (
          <>
            <TabsContent value="chart">
              <CardContent className="tabular-nums">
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
                <LineChart responsive data={rows} style={{ width: "100%", height }} margin={{ top: 8, right: labelEnds ? 44 : 8, bottom: 0, left: 0 }}>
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
              </CardContent>
            </TabsContent>
            <TabsContent value="table" className="pb-2 pt-4">
              <Table>
                <THead>
                  <tr>
                    <TH>{periodHeading}</TH>
                    {series.map((s) => (
                      <TH key={s.name} className="text-right">
                        {s.name}
                      </TH>
                    ))}
                  </tr>
                </THead>
                <TBody>
                  {rows.map((r) => (
                    <TR key={r.title}>
                      <TD className="whitespace-nowrap">{r.title}</TD>
                      {r.display.map((d, i) => (
                        <TD key={series[i].name} className="whitespace-nowrap text-right tabular-nums">
                          {d}
                        </TD>
                      ))}
                    </TR>
                  ))}
                </TBody>
              </Table>
            </TabsContent>
          </>
        )}
      </Tabs>
    </Card>
  );
}

/** Axis ticks from 0 in clean steps (1, 2, 2.5 or 5 × 10ⁿ, at least 1), about four intervals up to the maximum. */
function niceTicks(max: number): number[] {
  const raw = Math.max(max, 1) / 4;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 2.5, 5, 10].find((m) => m * magnitude >= raw)! * magnitude);
  const top = Math.ceil(max / step) * step || step;
  return Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
}

/** Values lead and series names follow, each keyed by a short stroke of its line colour. */
function TrendTooltip({ active, payload, series }: TooltipContentProps & { series: TrendSeries[] }) {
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
