import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { appointmentReminders, communications, followUps, patients, staff } from "@/lib/db/schema";
import { UserError } from "@/lib/action-result";
import type { DeliveryReport } from "../messaging";
import { audit, type Actor } from "./audit";

export const COMMUNICATION_PURPOSES = ["appointment_reminder", "follow_up", "payment_reminder", "lab_work", "recall", "general"] as const;

export const manualMessageSchema = z.object({
  patientId: z.uuid(),
  channel: z.enum(["whatsapp", "sms", "phone", "email", "in_person"]),
  purpose: z.enum(COMMUNICATION_PURPOSES),
  body: z.string().trim().max(2000).nullable(),
  appointmentId: z.uuid().optional(),
  followUpId: z.uuid().optional(),
  invoiceId: z.uuid().optional(),
});

export type ManualMessage = z.infer<typeof manualMessageSchema>;

/**
 * Records a message staff sent themselves (a WhatsApp chat opened from the app, a phone call). Its
 * status is "logged": the clinic system did not deliver it and cannot confirm delivery.
 */
export async function logManualMessage(actor: Actor, input: ManualMessage): Promise<void> {
  await db.transaction(async (tx) => {
    const [patient] = await tx.select({ name: patients.fullName }).from(patients).where(eq(patients.id, input.patientId));
    if (!patient) throw new UserError("Patient not found.");
    await tx.insert(communications).values({
      patientId: input.patientId,
      channel: input.channel,
      purpose: input.purpose,
      body: input.body,
      status: "logged",
      provider: input.channel === "whatsapp" ? "whatsapp_chat_link" : null,
      appointmentId: input.appointmentId,
      followUpId: input.followUpId,
      invoiceId: input.invoiceId,
      createdById: actor.id,
    });
    if (input.followUpId) {
      await tx
        .update(followUps)
        .set({ lastContactedAt: new Date() })
        .where(and(eq(followUps.id, input.followUpId), eq(followUps.patientId, input.patientId)));
    }
    await audit(tx, actor, {
      action: "communication.log",
      entityType: "communication",
      patientId: input.patientId,
      summary: `Contacted ${patient.name} by ${input.channel.replace("_", " ")} (${input.purpose.replace("_", " ")})`,
    });
  });
}

/**
 * Records what became of messages a provider took, with the reminders they were. Reports can come twice
 * or out of order: a message that arrived stays delivered.
 */
export async function recordDeliveries(reports: DeliveryReport[]): Promise<void> {
  for (const { messageId, status, error } of reports) {
    await db.transaction(async (tx) => {
      const [message] = await tx
        .update(communications)
        .set({ status, error })
        .where(and(eq(communications.providerMessageId, messageId), inArray(communications.status, status === "delivered" ? ["sent", "failed"] : ["sent"])))
        .returning({ id: communications.id });
      if (!message) return;
      await tx
        .update(appointmentReminders)
        .set({ status: status === "delivered" ? "sent" : "failed", lastError: error })
        .where(eq(appointmentReminders.communicationId, message.id));
    });
  }
}

export async function listPatientCommunications(patientId: string) {
  return db
    .select({
      id: communications.id,
      channel: communications.channel,
      direction: communications.direction,
      purpose: communications.purpose,
      body: communications.body,
      status: communications.status,
      provider: communications.provider,
      error: communications.error,
      createdAt: communications.createdAt,
      staffName: staff.fullName,
    })
    .from(communications)
    .leftJoin(staff, eq(staff.id, communications.createdById))
    .where(eq(communications.patientId, patientId))
    .orderBy(desc(communications.createdAt))
    .limit(200);
}
