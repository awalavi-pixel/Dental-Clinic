import { formatDate, weekday, WEEKDAYS, type DateRange, type DateString } from "./dates";

/** Days on which the whole clinic is closed (nobody named), or one dentist is away. */
export type DayOff = DateRange & { id: string; dentistId: string | null; dentistName: string | null; reason: string };

/** "Dr. Maryam Khan is away from 24 Dec 2026 to 28 Dec 2026 (Annual leave)." */
export function describeDayOff({ dentistName, from, to, reason }: Pick<DayOff, "dentistName" | "from" | "to" | "reason">): string {
  const when = from === to ? `on ${formatDate(from)}` : `from ${formatDate(from)} to ${formatDate(to)}`;
  return `${dentistName ? `${dentistName} is away` : "The clinic is closed"} ${when} (${reason}).`;
}

/** Why the clinic is closed on a day, or the dentist is away; null on a working day. */
export function whyClosed(day: DateString, dentistId: string | null, workingDays: readonly number[], daysOff: readonly DayOff[]): string | null {
  const off = daysOff.find((d) => d.from <= day && day <= d.to && (d.dentistId === null || d.dentistId === dentistId));
  if (off) return describeDayOff(off);
  return workingDays.includes(weekday(day)) ? null : `The clinic is closed on ${WEEKDAYS[weekday(day)]}s.`;
}

/**
 * The same in few words, above a day of the calendar: "Closed: Eid-ul-Fitr" or "Away: Dr. Maryam Khan";
 * in a dentist's own column "Away: Annual leave".
 */
export function dayOffNotes(day: DateString, dentistId: string | null, workingDays: readonly number[], daysOff: readonly DayOff[]): string[] {
  const off = daysOff.filter((d) => d.from <= day && day <= d.to);
  const closure = off.find((d) => d.dentistId === null);
  if (closure) return [`Closed: ${closure.reason}`];
  if (!workingDays.includes(weekday(day))) return ["Closed"];
  return dentistId ? off.filter((d) => d.dentistId === dentistId).map((d) => `Away: ${d.reason}`) : off.map((d) => `Away: ${d.dentistName}`);
}
