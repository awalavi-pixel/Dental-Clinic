import { and, desc, eq, gte, lt, lte } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { dailyClosings, staff } from "@/lib/db/schema";
import { UserError } from "@/lib/action-result";
import { addDays, formatDate, type DateRange, type DateString } from "@/lib/dates";
import { formatMoney, money, toDb } from "@/lib/money";
import { amount, optionalText } from "@/lib/validation";
import { audit, type Actor } from "./audit";
import { cashMovements } from "./finance-analytics";

/**
 * The cash count at the end of each day. Expected cash is the opening cash plus cash payments minus cash
 * expenses, saved as it was when the day was closed: a payment or expense changed afterwards shows up
 * as a day that needs recounting.
 */

export const closingSchema = z.object({
  openingCash: amount("Enter the cash in the drawer at the start of the day"),
  countedCash: amount("Enter the cash you counted"),
  notes: optionalText(500),
});

export type ClosingInput = z.infer<typeof closingSchema>;

export type Closing = {
  openingCash: string;
  expectedCash: string;
  countedCash: string;
  difference: string;
  notes: string | null;
  closedAt: Date;
  closedByName: string | null;
};

export type ClosingDay = {
  day: DateString;
  received: string;
  paidOut: string;
  closing: Closing | null;
  /** Cash payments or expenses of the day were changed after it was closed. */
  changedSince: boolean;
};

/** How counted cash compares with expected cash, e.g. "PKR 500 short". */
export function describeDifference(difference: string, currency: string): string {
  const d = money(difference);
  if (d.isZero()) return "the cash matches";
  return `${formatMoney(d.abs(), currency)} ${d.isNegative() ? "short" : "over"}`;
}

/** Cash movements and closings of the days in a range, newest first. Days with neither are left out. */
export async function listClosingDays(range: DateRange, timeZone: string): Promise<ClosingDay[]> {
  const [movements, closings] = await Promise.all([
    cashMovements(range, timeZone),
    db
      .select({
        day: dailyClosings.closingDate,
        openingCash: dailyClosings.openingCash,
        expectedCash: dailyClosings.expectedCash,
        countedCash: dailyClosings.countedCash,
        difference: dailyClosings.difference,
        notes: dailyClosings.notes,
        closedAt: dailyClosings.closedAt,
        closedByName: staff.fullName,
      })
      .from(dailyClosings)
      .leftJoin(staff, eq(staff.id, dailyClosings.closedById))
      .where(and(gte(dailyClosings.closingDate, range.from), lte(dailyClosings.closingDate, range.to))),
  ]);
  const closed = new Map(closings.map(({ day, ...closing }) => [day, closing]));
  return [...new Set([...movements.keys(), ...closed.keys()])]
    .sort()
    .reverse()
    .map((day) => {
      const received = movements.get(day)?.received ?? "0.00";
      const paidOut = movements.get(day)?.paidOut ?? "0.00";
      const closing = closed.get(day) ?? null;
      const changedSince = closing !== null && !money(closing.openingCash).plus(received).minus(paidOut).equals(closing.expectedCash);
      return { day, received, paidOut, closing, changedSince };
    });
}

/** One day's cash, with zeros when no cash moved. */
export async function getClosingDay(day: DateString, timeZone: string): Promise<ClosingDay> {
  const [row] = await listClosingDays({ from: day, to: day }, timeZone);
  return row ?? { day, received: "0.00", paidOut: "0.00", closing: null, changedSince: false };
}

/** The opening cash of the latest closing before a day: usually the float that stays in the drawer. */
export async function lastOpeningCash(day: DateString): Promise<{ day: DateString; amount: string } | null> {
  const [row] = await db
    .select({ day: dailyClosings.closingDate, amount: dailyClosings.openingCash })
    .from(dailyClosings)
    .where(lt(dailyClosings.closingDate, day))
    .orderBy(desc(dailyClosings.closingDate))
    .limit(1);
  return row ?? null;
}

/** Days before `today` that had cash movements, are not closed, and came after the clinic began closing its days. */
export async function listDaysToClose(today: DateString, timeZone: string): Promise<DateString[]> {
  const [first] = await db.select({ day: dailyClosings.closingDate }).from(dailyClosings).orderBy(dailyClosings.closingDate).limit(1);
  if (!first) return [];
  const monthAgo = addDays(today, -30);
  const days = await listClosingDays({ from: first.day > monthAgo ? first.day : monthAgo, to: addDays(today, -1) }, timeZone);
  return days.filter((d) => !d.closing).map((d) => d.day);
}

/** Closes a day. Returns the difference between the counted and the expected cash. */
export async function closeDay(actor: Actor, day: DateString, input: ClosingInput, settings: { timezone: string; currency: string }): Promise<{ difference: string }> {
  return db.transaction(async (tx) => {
    const movement = (await cashMovements({ from: day, to: day }, settings.timezone, tx)).get(day);
    const expected = money(input.openingCash)
      .plus(movement?.received ?? 0)
      .minus(movement?.paidOut ?? 0);
    const difference = toDb(money(input.countedCash).minus(expected));
    if (!money(difference).isZero() && !input.notes) {
      throw new UserError(`The cash counted is ${describeDifference(difference, settings.currency)}. Recount it, or add a note about the difference.`, "notes");
    }
    await tx.insert(dailyClosings).values({
      closingDate: day,
      openingCash: toDb(money(input.openingCash)),
      expectedCash: toDb(expected),
      countedCash: toDb(money(input.countedCash)),
      difference,
      notes: input.notes,
      closedById: actor.id,
    });
    await audit(tx, actor, {
      action: "closing.close",
      entityType: "closing",
      entityId: day,
      summary: `Closed ${formatDate(day)}: counted ${formatMoney(input.countedCash, settings.currency)} in cash, ${describeDifference(difference, settings.currency)}`,
    });
    return { difference };
  });
}

/** Reopens a closed day so its cash can be counted again. The earlier count stays in the audit log. */
export async function reopenDay(actor: Actor, day: DateString, reason: string, currency: string): Promise<void> {
  await db.transaction(async (tx) => {
    const [removed] = await tx.delete(dailyClosings).where(eq(dailyClosings.closingDate, day)).returning();
    if (!removed) throw new UserError("This day is not closed.");
    await audit(tx, actor, {
      action: "closing.reopen",
      entityType: "closing",
      entityId: day,
      summary: `Reopened ${formatDate(day)} (counted ${formatMoney(removed.countedCash, currency)}, ${describeDifference(removed.difference, currency)}): ${reason}`,
      changes: { closing: { from: removed, to: null } },
    });
  });
}
