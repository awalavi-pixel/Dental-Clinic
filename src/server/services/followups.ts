import { eq } from "drizzle-orm";
import { db, type Transaction } from "@/lib/db";
import { followUps } from "@/lib/db/schema";
import { formatDate } from "@/lib/dates";
import type { Priority } from "@/lib/billing";
import { audit, type Actor } from "./audit";

export type FollowUpDraft = {
  patientId: string;
  treatmentRecordId: string | null;
  treatmentId: string | null;
  dentistId: string | null;
  dueDate: string;
  reason: string;
  priority: Priority;
  notes: string | null;
};

/** Schedules a follow-up inside the caller's transaction. */
export async function insertFollowUp(tx: Transaction, actor: Actor, draft: FollowUpDraft, patientLabel: string): Promise<{ id: string }> {
  const [row] = await tx
    .insert(followUps)
    .values({ ...draft, createdById: actor.id })
    .returning({ id: followUps.id });
  await audit(tx, actor, {
    action: "followup.create",
    entityType: "follow_up",
    entityId: row.id,
    patientId: draft.patientId,
    summary: `Scheduled a follow-up for ${patientLabel} on ${formatDate(draft.dueDate)}: ${draft.reason}`,
  });
  return row;
}

/** A pending follow-up, for booking its appointment. */
export async function getPendingFollowUp(id: string) {
  const [row] = await db
    .select({ id: followUps.id, patientId: followUps.patientId, reason: followUps.reason, treatmentId: followUps.treatmentId, dentistId: followUps.dentistId, status: followUps.status })
    .from(followUps)
    .where(eq(followUps.id, id));
  return row && row.status === "pending" ? row : null;
}
