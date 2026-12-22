import { describe, expect, it } from "vitest";
import { formatCell, formatRow, granularityFor, granularityOptions, measureChange, previousRange, rangePresets, rangeProblem, readGranularity, readRange, splitRange, summaryTable, type Measure } from "@/lib/reports";

const range = (from: string, to: string) => ({ from, to });

describe("periods", () => {
  it("picks a period length that keeps charts readable", () => {
    expect(granularityFor(range("2026-12-01", "2026-12-31"))).toBe("day");
    expect(granularityFor(range("2026-07-01", "2026-12-22"))).toBe("week");
    expect(granularityFor(range("2026-01-01", "2026-12-31"))).toBe("month");
    expect(granularityFor(range("2022-01-01", "2026-12-31"))).toBe("year");
    expect(granularityOptions(range("2026-12-22", "2026-12-22"))).toEqual(["day"]);
    expect(granularityOptions(range("2026-01-01", "2026-12-31"))).toEqual(["day", "week", "month"]);
  });

  it("ignores a period length in the address that does not suit the range", () => {
    expect(readGranularity({ by: "week" }, range("2026-12-01", "2026-12-31"))).toBe("week");
    expect(readGranularity({ by: "year" }, range("2026-12-01", "2026-12-31"))).toBe("day");
    expect(readGranularity({ by: "century" }, range("2026-12-01", "2026-12-31"))).toBe("day");
  });

  it("splits a range into periods without gaps or overlaps", () => {
    const weeks = splitRange(range("2026-12-02", "2026-12-22"), "week");
    expect(weeks.map((w) => [w.key, w.from, w.to])).toEqual([
      ["2026-11-30", "2026-12-02", "2026-12-06"],
      ["2026-12-07", "2026-12-07", "2026-12-13"],
      ["2026-12-14", "2026-12-14", "2026-12-20"],
      ["2026-12-21", "2026-12-21", "2026-12-22"],
    ]);
    const months = splitRange(range("2025-11-15", "2027-01-10"), "month");
    expect(months).toHaveLength(15);
    expect(months[0]).toMatchObject({ key: "2025-11-01", from: "2025-11-15", label: "Nov 25" });
    expect(splitRange(range("2025-06-01", "2027-02-01"), "year").map((y) => y.label)).toEqual(["2025", "2026", "2027"]);
  });
});

describe("the period to compare with", () => {
  it.each([
    ["a whole month", "2026-03-01", "2026-03-31", "2026-02-01", "2026-02-28"],
    ["a month so far", "2026-12-01", "2026-12-22", "2026-11-01", "2026-11-22"],
    ["a month so far, longer than the one before", "2026-03-01", "2026-03-30", "2026-02-01", "2026-02-28"],
    ["a whole year", "2026-01-01", "2026-12-31", "2025-01-01", "2025-12-31"],
    ["a year so far", "2026-01-01", "2026-12-22", "2025-01-01", "2025-12-22"],
    ["a single day", "2026-12-22", "2026-12-22", "2026-12-21", "2026-12-21"],
    ["any ten days", "2026-12-05", "2026-12-14", "2026-11-25", "2026-12-04"],
  ])("%s", (_, from, to, previousFrom, previousTo) => {
    expect(previousRange(range(from, to))).toEqual(range(previousFrom, previousTo));
  });
});

describe("the period asked for", () => {
  it("reads valid dates and keeps the default otherwise", () => {
    const month = range("2026-12-01", "2026-12-22");
    expect(readRange({ from: "2026-01-01", to: "2026-06-30" }, month)).toEqual(range("2026-01-01", "2026-06-30"));
    expect(readRange({ from: "nonsense" }, month)).toEqual(month);
  });

  it("explains why a period cannot be used", () => {
    expect(rangeProblem(range("2026-12-22", "2026-12-01"))).toMatch(/start date is after/);
    expect(rangeProblem(range("1990-01-01", "2026-12-22"))).toMatch(/30 years/);
    expect(rangeProblem(range("2000-01-01", "2026-12-22"))).toBeNull();
  });

  it("offers ready-made periods", () => {
    const presets = Object.fromEntries(rangePresets("2026-03-15").map(({ label, ...r }) => [label, r]));
    expect(presets["Last month"]).toEqual(range("2026-02-01", "2026-02-28"));
    expect(presets["Last 12 months"]).toEqual(range("2025-04-01", "2026-03-15"));
    expect(presets["Last year"]).toEqual(range("2025-01-01", "2025-12-31"));
  });
});

describe("tables", () => {
  it("writes every kind of cell", () => {
    expect(formatCell("15000.00", "money")).toBe("15,000");
    expect(formatCell("15000.00", "money", "PKR")).toBe("PKR 15,000");
    expect(formatCell(1234, "count")).toBe("1,234");
    expect(formatCell(4.25, "decimal")).toBe("4.3");
    expect(formatCell(0.256, "percent")).toBe("26%");
    expect(formatCell("2.50", "quantity")).toBe("2.5");
    expect(formatCell("2026-03-15", "date")).toBe("15 Mar 2026");
    expect(formatCell("2026-03-15 17:30", "datetime")).toBe("15 Mar 2026, 5:30 PM");
    expect(formatCell(null, "money")).toBe("—");
  });

  it("puts figures beside those of the period before", () => {
    const measures: Measure[] = [
      { label: "Collected", kind: "money", value: "150.00", previous: "100.00" },
      { label: "New patients", kind: "count", value: 4, previous: 0 },
      { label: "Collection rate", kind: "percent", value: 0.9, previous: 0.8 },
    ];
    expect(measures.map(measureChange)).toEqual([0.5, null, null]);
    const table = summaryTable(measures, range("2026-11-01", "2026-11-30"));
    expect(table.columns.map((c) => c.label)).toEqual(["Figure", "This period", "November 2026", "Change"]);
    expect(formatRow(table, table.rows[0], "PKR")).toEqual(["Collected", "PKR 150", "PKR 100", "50%"]);
    expect(summaryTable(measures, null).columns).toHaveLength(2);
  });
});
