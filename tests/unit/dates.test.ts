import { describe, expect, it } from "vitest";
import {
  addDays, addMonths, ageOn, clockFromMinutes, daysBetween, eachDay, endOfMonth, formatClock, formatDate, formatDateTime, formatDuration, formatPeriod, formatRange, formatRelative,
  formatWorkingDays, isDateString, isTimeString, lastMonths, minutesOfDay, monthsBetween, rangeToUtc, startOfWeek, toZoned, zonedToUtc,
} from "@/lib/dates";

const KARACHI = "Asia/Karachi";

describe("calendar dates", () => {
  it("accepts real dates only", () => {
    expect(["2026-12-22", "2024-02-29"].every(isDateString)).toBe(true);
    expect(["2026-02-29", "2026-13-01", "2026-1-5", "22/12/2026", "", "2026-12-22T00:00"].some(isDateString)).toBe(false);
    expect(["00:00", "23:59", "11:30:00"].every(isTimeString)).toBe(true);
    expect(["24:00", "9:30", "12:60", ""].some(isTimeString)).toBe(false);
  });

  it("moves by days and months, keeping to the last day of a short month", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-03-01", -1)).toBe("2028-02-29");
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-01-31", 2)).toBe("2026-03-31");
    expect(addMonths("2026-03-15", -12)).toBe("2025-03-15");
    expect(endOfMonth("2026-02-10")).toBe("2026-02-28");
    expect(lastMonths("2026-02-10", 3)).toEqual(["2025-12", "2026-01", "2026-02"]);
  });

  it("starts the week on Monday", () => {
    expect(startOfWeek("2026-12-22")).toBe("2026-12-21");
    expect(startOfWeek("2026-12-21")).toBe("2026-12-21");
    expect(startOfWeek("2026-12-27")).toBe("2026-12-21");
  });

  it("counts days and birthdays", () => {
    expect(daysBetween("2026-02-27", "2026-03-01")).toBe(2);
    expect(eachDay("2026-12-30", "2027-01-02")).toEqual(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
    expect(ageOn("1990-12-22", "2026-12-21")).toBe(35);
    expect(ageOn("1990-12-22", "2026-12-22")).toBe(36);
    expect(ageOn("2000-02-29", "2026-02-28")).toBe(25);
  });

  it("counts whole months", () => {
    expect(monthsBetween("2025-12-22", "2026-12-22")).toBe(12);
    expect(monthsBetween("2025-12-23", "2026-12-22")).toBe(11);
    expect(monthsBetween("2026-11-30", "2027-01-01")).toBe(1);
    expect(monthsBetween("2026-12-22", "2026-12-22")).toBe(0);
  });
});

describe("the clinic's clock", () => {
  it("turns a time in Karachi into the right instant and back", () => {
    const instant = zonedToUtc("2026-12-22", "11:30", KARACHI);
    expect(instant.toISOString()).toBe("2026-12-22T06:30:00.000Z");
    expect(toZoned(instant, KARACHI)).toEqual({ date: "2026-12-22", time: "11:30" });
    // Two in the morning in Karachi is still the day before in UTC.
    expect(toZoned(new Date("2026-12-21T21:00:00Z"), KARACHI)).toEqual({ date: "2026-12-22", time: "02:00" });
  });

  it("covers whole days, also where clocks change", () => {
    const { start, end } = rangeToUtc("2026-12-22", "2026-12-22", KARACHI);
    expect([start.toISOString(), end.toISOString()]).toEqual(["2026-12-21T19:00:00.000Z", "2026-12-22T19:00:00.000Z"]);
    const london = rangeToUtc("2026-03-29", "2026-03-29", "Europe/London");
    expect((london.end.getTime() - london.start.getTime()) / 3_600_000).toBe(23);
  });
});

describe("display", () => {
  it("writes dates, times and lengths", () => {
    expect(formatDate("2026-12-05")).toBe("5 Dec 2026");
    expect(formatDate(null)).toBe("—");
    expect(["00:00", "11:30", "12:00", "21:30"].map(formatClock)).toEqual(["12:00 AM", "11:30 AM", "12:00 PM", "9:30 PM"]);
    expect(formatDateTime(new Date("2026-12-22T06:30:00Z"), KARACHI)).toBe("22 Dec 2026, 11:30 AM");
    expect([15, 60, 90].map(formatDuration)).toEqual(["15 min", "1 h", "1 h 30 min"]);
    expect([minutesOfDay("11:30"), clockFromMinutes(690)]).toEqual([690, "11:30"]);
  });

  it("writes ranges as short as they can be", () => {
    const range = (from: string, to: string) => formatRange({ from, to });
    expect(range("2026-12-22", "2026-12-22")).toBe("22 Dec 2026");
    expect(range("2026-12-01", "2026-12-31")).toBe("December 2026");
    expect(range("2026-01-01", "2026-12-31")).toBe("2026");
    expect(range("2026-12-01", "2026-12-22")).toBe("1 – 22 Dec 2026");
    expect(range("2026-11-01", "2026-12-22")).toBe("1 Nov – 22 Dec 2026");
    expect(range("2025-11-01", "2026-12-22")).toBe("1 Nov 2025 – 22 Dec 2026");
  });

  it("writes periods that are open at one end or both", () => {
    expect(formatPeriod({ from: "2026-12-01", to: "2026-12-22" })).toBe("1 – 22 Dec 2026");
    expect(formatPeriod({ from: "2026-12-01" })).toBe("Since 1 Dec 2026");
    expect(formatPeriod({ to: "2026-12-22" })).toBe("Up to 22 Dec 2026");
    expect(formatPeriod({})).toBe("All dates");
  });

  it("says how long ago something was", () => {
    const now = new Date("2026-12-22T12:00:00Z");
    const ago = (minutes: number) => formatRelative(new Date(now.getTime() - minutes * 60_000), KARACHI, now);
    expect([0.5, 5, 180, 1440, 4320, 14400].map(ago)).toEqual(["just now", "5 min ago", "3 h ago", "1 day ago", "3 days ago", "12 Dec 2026"]);
  });

  it("names working days", () => {
    expect(formatWorkingDays([0, 1, 2, 3, 4, 5, 6])).toBe("Every day");
    expect(formatWorkingDays([1, 2, 3, 4, 5, 6])).toBe("Monday to Saturday");
    expect(formatWorkingDays([6, 0, 1, 2, 3, 4])).toBe("Monday to Thursday, Saturday and Sunday");
    expect(formatWorkingDays([2, 5])).toBe("Tuesday and Friday");
  });
});
