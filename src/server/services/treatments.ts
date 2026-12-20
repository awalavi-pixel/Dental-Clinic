import { asc } from "drizzle-orm";
import { db } from "@/lib/db";
import { treatments } from "@/lib/db/schema";

/** Every catalogue treatment (active and retired), for filters over historical records. */
export async function listTreatmentOptions() {
  return db.select({ id: treatments.id, name: treatments.name }).from(treatments).orderBy(asc(treatments.sortOrder), asc(treatments.name));
}
