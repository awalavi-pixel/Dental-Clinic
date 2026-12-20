import { asc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { treatments } from "@/lib/db/schema";

/** Every catalogue treatment (active and retired), for filters over historical records. */
export async function listTreatmentOptions() {
  return db.select({ id: treatments.id, name: treatments.name }).from(treatments).orderBy(asc(treatments.sortOrder), asc(treatments.name));
}

/** Active catalogue entries for pickers (booking, recording treatment, invoices). */
export async function listActiveTreatments() {
  return db
    .select({
      id: treatments.id,
      name: treatments.name,
      category: treatments.category,
      standardPrice: treatments.standardPrice,
      durationMinutes: treatments.durationMinutes,
      chartCondition: treatments.chartCondition,
      requiresTooth: treatments.requiresTooth,
    })
    .from(treatments)
    .where(eq(treatments.isActive, true))
    .orderBy(asc(treatments.sortOrder), asc(treatments.name));
}

export type TreatmentOption = Awaited<ReturnType<typeof listActiveTreatments>>[number];
