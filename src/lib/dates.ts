import { TZDate } from "@date-fns/tz";
import { formatList } from "./utils";

/**
 * Date handling rules
 * - Calendar dates (registration date, visit date, due date…) are plain "YYYY-MM-DD" strings, exactly as
 *   stored in Postgres `date` columns. Arithmetic on them is done in UTC so it can never shift a day.
 * - Instants (appointment start, payment time…) are UTC `timestamptz` values, shown and entered in the
 *   clinic's time zone (clinic_settings.timezone), not the browser's, so every workstation agrees on "today".
 */

export type DateString = string; // YYYY-MM-DD
/** Calendar dates, both included. */
export type DateRange = { from: DateString; to: DateString };

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/;

export function isDateString(value: string): boolean {
  const m = DATE_RE.exec(value);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

export function isTimeString(value: string): boolean {
  return TIME_RE.test(value);
}

function parseDate(value: DateString): Date {
  if (!isDateString(value)) throw new Error(`Invalid date: ${value}`);
  const [y, m, d] = value.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function toDateString(d: Date): DateString {
  return d.toISOString().slice(0, 10);
}

const partsFormatters = new Map<string, Intl.DateTimeFormat>();
function zonedParts(instant: Date, timeZone: string) {
  let f = partsFormatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    partsFormatters.set(timeZone, f);
  }
  const parts = Object.fromEntries(f.formatToParts(instant).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

/** The calendar date and wall-clock time of an instant in the clinic's time zone. */
export function toZoned(instant: Date, timeZone: string): { date: DateString; time: string } {
  return zonedParts(instant, timeZone);
}

export function today(timeZone: string): DateString {
  return zonedParts(new Date(), timeZone).date;
}

/** Converts a wall-clock date and time in the clinic's zone to a UTC instant. */
export function zonedToUtc(date: DateString, time: string, timeZone: string): Date {
  if (!isDateString(date)) throw new Error(`Invalid date: ${date}`);
  if (!isTimeString(time)) throw new Error(`Invalid time: ${time}`);
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  return new Date(new TZDate(y, m - 1, d, hh, mm, 0, timeZone).getTime());
}

/** [start, end) instants covering the given calendar dates (inclusive) in the clinic's zone. */
export function rangeToUtc(from: DateString, to: DateString, timeZone: string): { start: Date; end: Date } {
  return { start: zonedToUtc(from, "00:00", timeZone), end: zonedToUtc(addDays(to, 1), "00:00", timeZone) };
}

export function addDays(date: DateString, days: number): DateString {
  const d = parseDate(date);
  d.setUTCDate(d.getUTCDate() + days);
  return toDateString(d);
}

export function addMonths(date: DateString, months: number): DateString {
  const d = parseDate(date);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, lastDay));
  return toDateString(d);
}

export function startOfMonth(date: DateString): DateString {
  return `${date.slice(0, 7)}-01`;
}

export function endOfMonth(date: DateString): DateString {
  return addDays(addMonths(startOfMonth(date), 1), -1);
}

/** The `count` calendar months ending with the month of `date`, oldest first, as "YYYY-MM". */
export function lastMonths(date: DateString, count: number): string[] {
  const first = addMonths(startOfMonth(date), -(count - 1));
  return Array.from({ length: count }, (_, i) => addMonths(first, i).slice(0, 7));
}

export function startOfYear(date: DateString): DateString {
  return `${date.slice(0, 4)}-01-01`;
}

export function endOfYear(date: DateString): DateString {
  return `${date.slice(0, 4)}-12-31`;
}

/** Monday-based week start. */
export function startOfWeek(date: DateString): DateString {
  const dow = weekday(date);
  return addDays(date, -((dow + 6) % 7));
}

/** Names by weekday number, as weekday() returns it and clinic_settings.working_days stores it. */
export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

/** Weekday numbers from Monday, the first day of the working week. */
export const WEEK_FROM_MONDAY = [1, 2, 3, 4, 5, 6, 0];

/** Working days in words: "Every day", "Monday to Saturday", "Monday to Thursday, Saturday and Sunday". */
export function formatWorkingDays(days: readonly number[]): string {
  if (days.length === 7) return "Every day";
  const runs: number[][] = [];
  for (const day of WEEK_FROM_MONDAY) {
    if (!days.includes(day)) continue;
    const run = runs.at(-1);
    if (run && WEEK_FROM_MONDAY.indexOf(run[run.length - 1]) === WEEK_FROM_MONDAY.indexOf(day) - 1) run.push(day);
    else runs.push([day]);
  }
  // Three days or more in a row are a range; shorter runs are listed by name.
  const parts = runs.flatMap((run) => (run.length > 2 ? [`${WEEKDAYS[run[0]]} to ${WEEKDAYS[run[run.length - 1]]}`] : run.map((day) => WEEKDAYS[day])));
  return formatList(parts);
}

/** 0 = Sunday … 6 = Saturday. */
export function weekday(date: DateString): number {
  return parseDate(date).getUTCDay();
}

export function daysBetween(from: DateString, to: DateString): number {
  return Math.round((parseDate(to).getTime() - parseDate(from).getTime()) / 86_400_000);
}

export function eachDay(from: DateString, to: DateString): DateString[] {
  const out: DateString[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Whole months from one date to another. */
export function monthsBetween(from: DateString, to: DateString): number {
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  return (ty - fy) * 12 + tm - fm - (td < fd ? 1 : 0);
}

export function ageOn(dateOfBirth: DateString, on: DateString): number {
  return Math.floor(monthsBetween(dateOfBirth, on) / 12);
}

/* ------------------------------------------------------------------ display */

const dateFormats = {
  short: { day: "numeric", month: "short" },
  medium: { day: "numeric", month: "short", year: "numeric" },
  long: { weekday: "long", day: "numeric", month: "long", year: "numeric" },
  day: { weekday: "short", day: "numeric", month: "short" },
  month: { month: "long", year: "numeric" },
  monthShort: { month: "short" },
  monthYear: { month: "short", year: "numeric" },
  weekday: { weekday: "short" },
  weekdayLong: { weekday: "long" },
} as const satisfies Record<string, Intl.DateTimeFormatOptions>;

export type DateStyle = keyof typeof dateFormats;

/** Formats a calendar date ("YYYY-MM-DD") without any time-zone shift. */
export function formatDate(date: DateString | null | undefined, style: DateStyle = "medium"): string {
  if (!date) return "—";
  return new Intl.DateTimeFormat("en-GB", { ...dateFormats[style], timeZone: "UTC" }).format(parseDate(date));
}

/** "22 Dec 2026", "December 2026", "2026", "1 – 22 Dec 2026", "1 Nov – 22 Dec 2026" or "1 Nov 2025 – 22 Dec 2026". */
export function formatRange({ from, to }: DateRange): string {
  if (from === to) return formatDate(from);
  if (from === startOfYear(from) && to === endOfYear(from)) return from.slice(0, 4);
  if (from === startOfMonth(from) && to === endOfMonth(from)) return formatDate(from, "month");
  if (from.slice(0, 7) === to.slice(0, 7)) return `${Number(from.slice(8))} – ${formatDate(to)}`;
  if (from.slice(0, 4) === to.slice(0, 4)) return `${formatDate(from, "short")} – ${formatDate(to)}`;
  return `${formatDate(from)} – ${formatDate(to)}`;
}

/** A period that may be open at one end or both. */
export function formatPeriod({ from, to }: Partial<DateRange>): string {
  if (from && to) return formatRange({ from, to });
  return from ? `Since ${formatDate(from)}` : to ? `Up to ${formatDate(to)}` : "All dates";
}

/** "2:30 PM" in the clinic's zone (plain ASCII, so it also prints in PDFs). */
export function formatTime(instant: Date, timeZone: string): string {
  return formatClock(toZoned(instant, timeZone).time);
}

/** "14:30" → "2:30 PM" */
export function formatClock(time: string): string {
  const [h, m] = time.split(":").map(Number);
  const suffix = h >= 12 ? "PM" : "AM";
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${suffix}`;
}

export function formatDateTime(instant: Date | null | undefined, timeZone: string): string {
  if (!instant) return "—";
  const { date } = toZoned(instant, timeZone);
  return `${formatDate(date)}, ${formatTime(instant, timeZone)}`;
}

/** "5 min ago", "3 h ago", "2 days ago" — falls back to the date for older instants. */
export function formatRelative(instant: Date, timeZone: string, now = new Date()): string {
  const seconds = Math.round((now.getTime() - instant.getTime()) / 1000);
  if (seconds < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days} day${days === 1 ? "" : "s"} ago`;
  return formatDate(toZoned(instant, timeZone).date);
}

export function minutesOfDay(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

export function clockFromMinutes(total: number): string {
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

/** 30 → "30 min", 90 → "1 h 30 min", 120 → "2 h". */
export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}
