import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { followUps } from "@/lib/db/schema";

/** A pending follow-up, for booking its appointment. */
export async function getPendingFollowUp(id: string) {
  const [row] = await db
    .select({ id: followUps.id, patientId: followUps.patientId, reason: followUps.reason, treatmentId: followUps.treatmentId, dentistId: followUps.dentistId, status: followUps.status })
    .from(followUps)
    .where(eq(followUps.id, id));
  return row && row.status === "pending" ? row : null;
}
