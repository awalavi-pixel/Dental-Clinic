import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { clinicSettings } from "@/lib/db/schema";

export type ClinicSettings = typeof clinicSettings.$inferSelect;

export async function loadSettings(): Promise<ClinicSettings> {
  const [row] = await db.select().from(clinicSettings).where(eq(clinicSettings.id, 1));
  if (!row) throw new Error("Clinic settings are missing. Run `npm run db:seed` to initialise the database.");
  return row;
}
