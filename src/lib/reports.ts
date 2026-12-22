import { addDays, addMonths, daysBetween, endOfMonth, endOfYear, formatClock, formatDate, formatRange, startOfMonth, startOfWeek, startOfYear, type DateRange, type DateString } from "./dates";
import { formatAmount, formatMoney, formatNumber, formatPercent, formatQuantity, relativeChange } from "./money";
import type { Permission } from "./permissions";
import { readDate, readEnum, type SearchParams } from "./search-params";

/** Reports, periods, ranges and tables shared by the report screens, their exports and the queries behind them. */

/** Each report opens for anyone with one of its permissions. */
export const REPORTS = {
  financial: { label: "Financial", permissions: ["reports.financial"] },
  patients: { label: "Patients", permissions: ["reports.operational"] },
  operations: { label: "Operations", permissions: ["reports.operational"] },
  closing: { label: "Daily closing", permissions: ["closing.manage", "reports.financial"] },
} as const satisfies Record<string, { label: string; permissions: Permission[] }>;

export type ReportKey = keyof typeof REPORTS;
export const REPORT_KEYS = Object.keys(REPORTS) as ReportKey[];

export function canOpenReport(user: { permissions: Permission[] }, report: ReportKey): boolean {
  return REPORTS[report].permissions.some((p) => user.permissions.includes(p));
}

/* ----------------------------------------------------------------- periods */

export const GRANULARITIES = ["day", "week", "month", "year"] as const;
export type Granularity = (typeof GRANULARITIES)[number];

/** Keeps a chart readable at any range: days up to a month, weeks up to half a year, months up to three years, then years. */
export function granularityFor({ from, to }: DateRange): Granularity {
  const days = daysBetween(from, to) + 1;
  if (days <= 31) return "day";
  if (days <= 184) return "week";
  if (days <= 3 * 366) return "month";
  return "year";
}

const DAYS_IN: Record<Granularity, number> = { day: 1, week: 7, month: 28, year: 365 };
const MAX_POINTS = 400;

/** The period lengths a range can be split into: at least two points, and no more than a chart can show. */
export function granularityOptions(range: DateRange): Granularity[] {
  const days = daysBetween(range.from, range.to) + 1;
  return GRANULARITIES.filter((g) => g === granularityFor(range) || (days > DAYS_IN[g] && days <= DAYS_IN[g] * MAX_POINTS));
}

/** The period length chosen in the URL as `by`, when it suits the range; otherwise the natural one. */
export function readGranularity(params: SearchParams, range: DateRange): Granularity {
  return readEnum(params, "by", granularityOptions(range)) ?? granularityFor(range);
}

/** One point of a trend. `key` is the calendar start of the period, as Postgres `date_trunc` returns it. */
export type Period = DateRange & { key: DateString; label: string; title: string };

const periodStart: Record<Granularity, (date: DateString) => DateString> = {
  day: (d) => d,
  week: startOfWeek,
  month: startOfMonth,
  year: startOfYear,
};

const nextPeriod: Record<Granularity, (start: DateString) => DateString> = {
  day: (d) => addDays(d, 1),
  week: (d) => addDays(d, 7),
  month: (d) => addMonths(d, 1),
  year: (d) => addMonths(d, 12),
};

/** Splits a range into calendar days, weeks (from Monday), months or years; the first and last are cut to the range. */
export function splitRange(range: DateRange, granularity: Granularity): Period[] {
  const manyYears = range.to >= addMonths(startOfMonth(range.from), 12);
  const axisLabel = (from: DateString) => {
    if (granularity === "year") return from.slice(0, 4);
    if (granularity === "month") return manyYears ? `${formatDate(from, "monthShort")} ${from.slice(2, 4)}` : formatDate(from, "monthShort");
    return formatDate(from, "short");
  };
  const periods: Period[] = [];
  for (let key = periodStart[granularity](range.from); key <= range.to; key = nextPeriod[granularity](key)) {
    const last = addDays(nextPeriod[granularity](key), -1);
    const from = key < range.from ? range.from : key;
    const to = last > range.to ? range.to : last;
    periods.push({ key, from, to, label: axisLabel(from), title: formatRange({ from, to }) });
  }
  return periods;
}

/* ------------------------------------------------------------------ ranges */

/**
 * The period a range is compared with. Calendar months and years are compared with the one before
 * (a month or year so far, with the same days of the one before); any other range with the same
 * number of days just before it.
 */
export function previousRange({ from, to }: DateRange): DateRange {
  if (from === startOfYear(from) && to.slice(0, 4) === from.slice(0, 4) && to.slice(5, 7) !== "01") return { from: addMonths(from, -12), to: addMonths(to, -12) };
  if (from === startOfMonth(from) && to.slice(0, 7) === from.slice(0, 7)) {
    const start = addMonths(from, -1);
    return { from: start, to: to === endOfMonth(from) ? endOfMonth(start) : addMonths(to, -1) };
  }
  const days = daysBetween(from, to) + 1;
  return { from: addDays(from, -days), to: addDays(from, -1) };
}

/** The period chosen in the URL as `from` and `to`, or the one given when the URL has none. */
export function readRange(params: SearchParams, otherwise: DateRange): DateRange {
  const to = readDate(params, "to") ?? otherwise.to;
  return { from: readDate(params, "from") ?? otherwise.from, to };
}

export function monthToDate(today: DateString): DateRange {
  return { from: startOfMonth(today), to: today };
}

/** The current month so far and the 11 before it. */
export function lastTwelveMonths(today: DateString): DateRange {
  return { from: addMonths(startOfMonth(today), -11), to: today };
}

const MAX_YEARS = 30;

/** Why a report cannot be made for these dates, or null when it can. */
export function rangeProblem({ from, to }: DateRange): string | null {
  if (from > to) return "The start date is after the end date.";
  if (to >= addMonths(from, MAX_YEARS * 12)) return `Choose a period of up to ${MAX_YEARS} years.`;
  return null;
}

export type RangePreset = DateRange & { label: string };

/** Ready-made ranges for the report filters, in the clinic's calendar. */
export function rangePresets(today: DateString): RangePreset[] {
  const month = startOfMonth(today);
  const lastMonth = addMonths(month, -1);
  const lastYear = addMonths(startOfYear(today), -12);
  return [
    { label: "This month", ...monthToDate(today) },
    { label: "Last month", from: lastMonth, to: endOfMonth(lastMonth) },
    { label: "Last 30 days", from: addDays(today, -29), to: today },
    { label: "Last 3 months", from: addMonths(month, -2), to: today },
    { label: "This year", from: startOfYear(today), to: today },
    { label: "Last year", from: lastYear, to: endOfYear(lastYear) },
    { label: "Last 12 months", ...lastTwelveMonths(today) },
    { label: "Last 5 years", from: addMonths(startOfYear(today), -48), to: today },
  ];
}

/* ------------------------------------------------------------------ tables */

/** Dates hold "2026-03-15", dates with a time "2026-03-15 17:30" on the clinic's clock. */
export type ColumnKind = "text" | "money" | "count" | "decimal" | "percent" | "quantity" | "date" | "datetime";
export type ReportColumn = { label: string; kind: ColumnKind };
/** Money cells hold decimal strings ("15000.00"), percentages a share between 0 and 1. */
export type ReportCell = string | number | null;
export type ReportRow = {
  cells: ReportCell[];
  /** Opens the records behind the row on screen; exports leave it out. */
  href?: string;
  /** Replaces the columns' kinds in a table whose rows measure different things. Its money cells name the currency. */
  kinds?: ColumnKind[];
};

/** A table that looks the same on screen and in every export. */
export type ReportTable = {
  title: string;
  /** What the figures mean. */
  note?: string;
  columns: ReportColumn[];
  rows: ReportRow[];
  total?: ReportCell[];
};

/** A cell as people read it. Money names its currency only when one is given: a table names it once in its heading. */
export function formatCell(cell: ReportCell, kind: ColumnKind, currency?: string): string {
  if (cell === null) return "—";
  switch (kind) {
    case "text":
      return String(cell);
    case "money":
      return currency ? formatMoney(cell, currency) : formatAmount(cell);
    case "count":
      return formatNumber(cell);
    case "decimal":
      return Number(cell).toFixed(1);
    case "percent":
      return formatPercent(Number(cell));
    case "quantity":
      return formatQuantity(cell);
    case "date":
      return formatDate(String(cell));
    case "datetime": {
      const [date, time] = String(cell).split(" ");
      return `${formatDate(date)}, ${formatClock(time)}`;
    }
  }
}

/** The cells of a row as text; a row with its own kinds names the currency in its money cells. */
export function formatRow(table: ReportTable, row: ReportRow, currency: string): string[] {
  return row.cells.map((cell, i) => (row.kinds ? formatCell(cell, row.kinds[i], currency) : formatCell(cell, table.columns[i].kind)));
}

/** Whether a column holds numbers, which are aligned right. */
export function isNumericColumn(table: ReportTable, index: number): boolean {
  return table.columns[index].kind !== "text" || table.rows.some((r) => r.kinds && r.kinds[index] !== "text");
}

/* ---------------------------------------------------------------- measures */

/** A headline figure, with the same figure for the previous period when the two can be compared. */
export type Measure = {
  label: string;
  kind: Exclude<ColumnKind, "text" | "date" | "datetime">;
  value: ReportCell;
  previous?: ReportCell;
  /** Context shown under the figure on screen, e.g. "624 invoices". */
  detail?: string;
  /** The direction that is good news; left out when neither is. */
  better?: "up" | "down";
  /** Opens the records behind the figure. */
  href?: string;
};

/** The change since the previous period as a share of it; percentages and figures without a comparison have none. */
export function measureChange({ kind, value, previous }: Measure): number | null {
  if (kind === "percent" || value === null || previous === undefined || previous === null) return null;
  return relativeChange(value, previous);
}

/** The measures as the first table of an export, beside the previous period when there is one. */
export function summaryTable(measures: Measure[], previous: DateRange | null, note?: string): ReportTable {
  const compared = previous !== null;
  return {
    title: "Summary",
    note,
    columns: [
      { label: "Figure", kind: "text" },
      { label: compared ? "This period" : "Value", kind: "text" },
      ...(compared
        ? ([
            { label: formatRange(previous), kind: "text" },
            { label: "Change", kind: "percent" },
          ] as const)
        : []),
    ],
    rows: measures.map((m) => ({
      cells: compared ? [m.label, m.value, m.previous ?? null, measureChange(m)] : [m.label, m.value],
      kinds: compared ? ["text", m.kind, m.kind, "percent"] : ["text", m.kind],
    })),
  };
}
