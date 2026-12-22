import { and, eq, gte, inArray, isNull, lt, lte, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { appointments, followUps, patients } from "@/lib/db/schema";
import { minutesOfDay, rangeToUtc, toZoned } from "@/lib/dates";
import { closedOn } from "../services/days-off";
import type { ClinicSettings } from "../services/settings";

export async function sidebarBadges(today: string, timeZone: string) {
  const { start, end } = rangeToUtc(today, today, timeZone);
  const [appt] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(appointments)
    .where(
      and(
        gte(appointments.startsAt, start),
        lt(appointments.startsAt, end),
        inArray(appointments.status, ["scheduled", "confirmed", "arrived", "in_treatment"]),
      ),
    );
  const [fu] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(followUps)
    .innerJoin(patients, and(eq(patients.id, followUps.patientId), isNull(patients.deletedAt)))
    .where(and(eq(followUps.status, "pending"), lte(followUps.dueDate, today)));
  return { appointments: appt.n, followUps: fu.n };
}

export async function isClinicOpen(settings: ClinicSettings, now = new Date()): Promise<boolean> {
  const { date, time } = toZoned(now, settings.timezone);
  const m = minutesOfDay(time);
  if (m < minutesOfDay(settings.openingTime) || m >= minutesOfDay(settings.closingTime)) return false;
  return (await closedOn(settings, date, null)) === null;
}
