import { and, count, eq, isNull, lt, sql } from "drizzle-orm";
import { db, type Transaction } from "@/lib/db";
import { appointmentReminders, appointments, communications, patients, staff } from "@/lib/db/schema";
import { UserError } from "@/lib/action-result";
import { formatClock, formatDate, toZoned } from "@/lib/dates";
import { fillTemplate } from "@/lib/utils";
import { sendSms, sendWhatsAppTemplate, smsConfig, whatsappConfig } from "../messaging";
import { audit, type Actor } from "./audit";
import type { ClinicSettings } from "./settings";

/** Messaging is switched off or not set up; nothing was sent. */
export class NotConfiguredError extends Error {}

type ReminderTarget = { patientId: string; patientName: string; phone: string; dentistName: string; startsAt: Date };

/** Placeholder values for the clinic's message templates ({patient}, {date}, …). */
export function appointmentTemplateValues(settings: ClinicSettings, target: Omit<ReminderTarget, "patientId" | "phone">): Record<string, string> {
  const when = toZoned(target.startsAt, settings.timezone);
  return {
    patient: target.patientName,
    clinic: settings.name,
    date: formatDate(when.date, "long"),
    time: formatClock(when.time),
    dentist: target.dentistName,
    phone: settings.phone ?? "",
  };
}

async function deliver(channel: string, settings: ClinicSettings, target: ReminderTarget): Promise<{ provider: string; messageId: string; body: string }> {
  const values = appointmentTemplateValues(settings, target);
  if (channel === "whatsapp") {
    const config = whatsappConfig();
    if (!config) throw new NotConfiguredError("WhatsApp sending is not configured (WHATSAPP_* environment variables).");
    const parameters = [values.patient, values.clinic, values.date, values.time, values.dentist, values.phone];
    const { messageId } = await sendWhatsAppTemplate(config, target.phone, parameters);
    return { provider: "whatsapp_cloud_api", messageId, body: `Template ${config.templateName}: ${parameters.join(" · ")}` };
  }
  if (channel === "sms") {
    const config = smsConfig();
    if (!config) throw new NotConfiguredError("SMS sending is not configured (TWILIO_* environment variables).");
    const text = fillTemplate(settings.whatsappReminderTemplate, values);
    const { messageId } = await sendSms(config, target.phone, text);
    return { provider: "twilio", messageId, body: text };
  }
  throw new NotConfiguredError(`Reminders cannot be sent automatically by ${channel}.`);
}

async function loadTarget(appointmentId: string) {
  const [row] = await db
    .select({
      status: appointments.status,
      startsAt: appointments.startsAt,
      patientId: patients.id,
      patientName: patients.fullName,
      phone: sql<string>`coalesce(${patients.whatsapp}, ${patients.phone})`,
      dentistName: staff.fullName,
    })
    .from(appointments)
    .innerJoin(patients, eq(patients.id, appointments.patientId))
    .innerJoin(staff, eq(staff.id, appointments.dentistId))
    .where(eq(appointments.id, appointmentId));
  return row ?? null;
}

/* --------------------------------------------------------------- planning */

/**
 * Plans the automatic reminders of upcoming appointments from the clinic's reminder settings, in place of
 * the ones still waiting: for one appointment, or for all of them when the settings themselves changed.
 */
export async function planReminders(tx: Transaction, settings: ClinicSettings, appointmentId?: string): Promise<void> {
  await cancelReminders(tx, appointmentId);
  if (!settings.remindersEnabled) return;
  await tx.execute(sql`
    insert into ${appointmentReminders} (appointment_id, channel, offset_minutes, scheduled_for)
    select a.id, ${settings.reminderChannel}::comm_channel, o.minutes, a.starts_at - make_interval(mins => o.minutes)
    from ${appointments} a
    cross join unnest(${sql.param(settings.reminderOffsetsMinutes)}::integer[]) as o(minutes)
    where a.status in ('scheduled', 'confirmed')
      and a.starts_at - make_interval(mins => o.minutes) > now()
      ${appointmentId ? sql`and a.id = ${appointmentId}` : sql``}
    on conflict (appointment_id, channel, offset_minutes) do update
    set scheduled_for = excluded.scheduled_for, status = 'pending', attempts = 0, last_error = null, communication_id = null, processed_at = null`);
}

/** Cancels the reminders still waiting: of one appointment, or of all. */
export async function cancelReminders(tx: Transaction, appointmentId?: string): Promise<void> {
  await tx
    .update(appointmentReminders)
    .set({ status: "cancelled", processedAt: new Date() })
    .where(and(eq(appointmentReminders.status, "pending"), appointmentId ? eq(appointmentReminders.appointmentId, appointmentId) : undefined));
}

/** Reminders whose time passed over half an hour ago without anyone trying to send them: the scheduler is not calling the app. */
export async function countUnsentReminders(): Promise<number> {
  const [row] = await db
    .select({ count: count() })
    .from(appointmentReminders)
    .where(and(eq(appointmentReminders.status, "pending"), isNull(appointmentReminders.processedAt), lt(appointmentReminders.scheduledFor, sql`now() - interval '30 minutes'`)));
  return row.count;
}

/* ---------------------------------------------------------------- sending */

const MAX_ATTEMPTS = 3;

/**
 * Sends reminders that are due. Each run claims rows with a 10-minute lease (FOR UPDATE SKIP LOCKED), so
 * overlapping runs never send the same reminder twice; failed sends are retried up to three times.
 */
export async function processDueReminders(settings: ClinicSettings): Promise<{ sent: number; failed: number; skipped: number; retrying: number }> {
  const claimed = await db.execute<{ id: string; appointment_id: string; channel: string; attempts: number }>(sql`
    update ${appointmentReminders} r
    set processed_at = now(), attempts = r.attempts + 1
    where r.id in (
      select id from ${appointmentReminders}
      where status = 'pending' and scheduled_for <= now()
        and (processed_at is null or processed_at < now() - interval '10 minutes')
      order by scheduled_for
      limit 50
      for update skip locked
    )
    returning r.id, r.appointment_id, r.channel, r.attempts`);

  const result = { sent: 0, failed: 0, skipped: 0, retrying: 0 };
  for (const reminder of claimed.rows) {
    const target = await loadTarget(reminder.appointment_id);
    if (!target || !["scheduled", "confirmed"].includes(target.status) || target.startsAt <= new Date()) {
      await db.update(appointmentReminders).set({ status: "skipped", lastError: "The appointment is no longer upcoming." }).where(eq(appointmentReminders.id, reminder.id));
      result.skipped++;
      continue;
    }
    try {
      const delivery = await deliver(reminder.channel, settings, target);
      await db.transaction(async (tx) => {
        const [message] = await tx
          .insert(communications)
          .values({
            patientId: target.patientId,
            channel: reminder.channel as "whatsapp" | "sms",
            purpose: "appointment_reminder",
            body: delivery.body,
            status: "sent",
            provider: delivery.provider,
            providerMessageId: delivery.messageId,
            appointmentId: reminder.appointment_id,
            sentAt: new Date(),
          })
          .returning({ id: communications.id });
        await tx
          .update(appointmentReminders)
          .set({ status: "sent", lastError: null, communicationId: message.id })
          .where(eq(appointmentReminders.id, reminder.id));
      });
      result.sent++;
    } catch (error) {
      const message = (error as Error).message;
      if (error instanceof NotConfiguredError) {
        await db.update(appointmentReminders).set({ status: "skipped", lastError: message }).where(eq(appointmentReminders.id, reminder.id));
        result.skipped++;
      } else if (reminder.attempts >= MAX_ATTEMPTS) {
        await db.transaction(async (tx) => {
          const [failed] = await tx
            .insert(communications)
            .values({
              patientId: target.patientId,
              channel: reminder.channel as "whatsapp" | "sms",
              purpose: "appointment_reminder",
              status: "failed",
              error: message,
              appointmentId: reminder.appointment_id,
            })
            .returning({ id: communications.id });
          await tx.update(appointmentReminders).set({ status: "failed", lastError: message, communicationId: failed.id }).where(eq(appointmentReminders.id, reminder.id));
        });
        result.failed++;
      } else {
        // Stays pending; the lease expires and the next run retries.
        await db.update(appointmentReminders).set({ lastError: message }).where(eq(appointmentReminders.id, reminder.id));
        result.retrying++;
      }
    }
  }
  return result;
}

/** Sends a reminder immediately (staff action), through the clinic's reminder channel. */
export async function sendReminderNow(actor: Actor, appointmentId: string, settings: ClinicSettings): Promise<void> {
  const target = await loadTarget(appointmentId);
  if (!target) throw new UserError("Appointment not found.");
  if (!["scheduled", "confirmed"].includes(target.status) || target.startsAt <= new Date()) throw new UserError("Reminders can only be sent for upcoming appointments.");
  const channel = settings.reminderChannel;
  try {
    const delivery = await deliver(channel, settings, target);
    await db.transaction(async (tx) => {
      await tx.insert(communications).values({
        patientId: target.patientId,
        channel: channel as "whatsapp" | "sms",
        purpose: "appointment_reminder",
        body: delivery.body,
        status: "sent",
        provider: delivery.provider,
        providerMessageId: delivery.messageId,
        appointmentId,
        createdById: actor.id,
        sentAt: new Date(),
      });
      await audit(tx, actor, {
        action: "appointment.reminder_sent",
        entityType: "appointment",
        entityId: appointmentId,
        patientId: target.patientId,
        summary: `Sent an appointment reminder to ${target.patientName} by ${channel === "sms" ? "SMS" : "WhatsApp"}`,
      });
    });
  } catch (error) {
    if (error instanceof NotConfiguredError) throw new UserError(error.message);
    await db.insert(communications).values({
      patientId: target.patientId,
      channel: channel as "whatsapp" | "sms",
      purpose: "appointment_reminder",
      status: "failed",
      error: (error as Error).message,
      appointmentId,
      createdById: actor.id,
    });
    throw new UserError((error as Error).message);
  }
}
