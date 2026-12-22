import { and, asc, eq, gte, isNull, lte, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { UserError } from "@/lib/action-result";
import { addDays, type DateRange, type DateString } from "@/lib/dates";
import { describeDayOff, whyClosed, type DayOff } from "@/lib/days-off";
import { db, type DbOrTx, type Transaction } from "@/lib/db";
import { daysOff, doctors, staff } from "@/lib/db/schema";
import { requiredDate, requiredText } from "@/lib/validation";
import { audit, diff, type Actor } from "./audit";
import type { ClinicSettings } from "./settings";

export const dayOffSchema = z
  .object({
    who: z.union([z.literal("clinic"), z.uuid()], "Choose who is away"),
    from: requiredDate(),
    to: requiredDate(),
    reason: requiredText(120),
  })
  .refine((v) => v.to >= v.from, { path: ["to"], message: "Must not be before the first day" })
  .refine((v) => v.to < addDays(v.from, 366), { path: ["to"], message: "At most one year" })
  .transform(({ who, from, to, reason }) => ({ dentistId: who === "clinic" ? null : who, fromDate: from, toDate: to, reason }));
export type DayOffInput = z.infer<typeof dayOffSchema>;

const columns = { id: daysOff.id, dentistId: daysOff.dentistId, dentistName: staff.fullName, from: daysOff.fromDate, to: daysOff.toDate, reason: daysOff.reason };

/** Closures of the clinic, then dentists' leave (or only one dentist's), that fall on any of these days. */
export async function listDaysOff({ from, to }: DateRange, dentistId?: string | null, conn: DbOrTx = db): Promise<DayOff[]> {
  return conn
    .select(columns)
    .from(daysOff)
    .leftJoin(staff, eq(staff.id, daysOff.dentistId))
    .where(and(lte(daysOff.fromDate, to), gte(daysOff.toDate, from), dentistId ? or(isNull(daysOff.dentistId), eq(daysOff.dentistId, dentistId)) : undefined))
    .orderBy(sql`${daysOff.dentistId} is not null`, asc(daysOff.fromDate));
}

/** Why the clinic is closed on this day, or the dentist is away; null on a working day. */
export async function closedOn(settings: ClinicSettings, day: DateString, dentistId: string | null, conn: DbOrTx = db): Promise<string | null> {
  return whyClosed(day, dentistId, settings.workingDays, await listDaysOff({ from: day, to: day }, dentistId, conn));
}

/** The appointment `a` is still ahead, on a day off of the clinic or of its dentist. */
const bookedOnDayOff = (timeZone: string): SQL => sql`
  a.status in ('scheduled', 'confirmed') and a.starts_at > now()
  and (days_off.dentist_id is null or days_off.dentist_id = a.dentist_id)
  and (a.starts_at at time zone ${timeZone})::date between days_off.from_date and days_off.to_date`;

const bookedCount = (timeZone: string) => sql<number>`(select count(*)::int from appointments a where ${bookedOnDayOff(timeZone)})`;

export type ComingDayOff = DayOff & { booked: number };

/** Days off that are not over, soonest first, with the number of appointments that still have to be moved. */
export async function listComingDaysOff(today: DateString, timeZone: string): Promise<ComingDayOff[]> {
  return db
    .select({ ...columns, booked: bookedCount(timeZone) })
    .from(daysOff)
    .leftJoin(staff, eq(staff.id, daysOff.dentistId))
    .where(gte(daysOff.toDate, today))
    .orderBy(asc(daysOff.fromDate), asc(daysOff.toDate));
}

/** Appointments that have to be moved because the clinic is closed or the dentist is away. */
export async function countBookedOnDaysOff(timeZone: string): Promise<number> {
  const { rows } = await db.execute<{ count: number }>(sql`select count(*)::int as count from appointments a where exists (select 1 from days_off where ${bookedOnDayOff(timeZone)})`);
  return rows[0].count;
}

async function describe(tx: Transaction, input: DayOffInput): Promise<string> {
  const names = input.dentistId
    ? await tx.select({ name: staff.fullName }).from(staff).innerJoin(doctors, eq(doctors.staffId, staff.id)).where(eq(staff.id, input.dentistId))
    : [{ name: null }];
  if (!names.length) throw new UserError("Choose a dentist of this clinic.", "who");
  return describeDayOff({ dentistName: names[0].name, from: input.fromDate, to: input.toDate, reason: input.reason });
}

/** Enters days off, or changes them. Appointments already booked stay where they are; `booked` says how many there are to move. */
export async function saveDayOff(actor: Actor, id: string | null, input: DayOffInput, timeZone: string): Promise<{ id: string; booked: number }> {
  return db.transaction(async (tx) => {
    const summary = await describe(tx, input);
    let saved = id;
    if (saved === null) {
      const [row] = await tx.insert(daysOff).values({ ...input, createdById: actor.id }).returning({ id: daysOff.id });
      saved = row.id;
      await audit(tx, actor, { action: "day_off.create", entityType: "day_off", entityId: saved, summary: `Entered days off: ${summary}` });
    } else {
      const [before] = await tx
        .select({ dentistId: daysOff.dentistId, fromDate: daysOff.fromDate, toDate: daysOff.toDate, reason: daysOff.reason })
        .from(daysOff)
        .where(eq(daysOff.id, saved))
        .for("update");
      if (!before) throw new UserError("These days off no longer exist.");
      const changes = diff(before, input);
      if (Object.keys(changes).length) {
        await tx.update(daysOff).set(input).where(eq(daysOff.id, saved));
        await audit(tx, actor, { action: "day_off.update", entityType: "day_off", entityId: saved, summary: `Changed days off: ${summary}`, changes });
      }
    }
    const [{ booked }] = await tx.select({ booked: bookedCount(timeZone) }).from(daysOff).where(eq(daysOff.id, saved));
    return { id: saved, booked };
  });
}

export async function removeDayOff(actor: Actor, id: string): Promise<void> {
  await db.transaction(async (tx) => {
    const [row] = await tx.delete(daysOff).where(eq(daysOff.id, id)).returning({ dentistId: daysOff.dentistId, fromDate: daysOff.fromDate, toDate: daysOff.toDate, reason: daysOff.reason });
    if (!row) throw new UserError("These days off no longer exist.");
    await audit(tx, actor, { action: "day_off.delete", entityType: "day_off", entityId: id, summary: `Removed days off: ${await describe(tx, row)}` });
  });
}
