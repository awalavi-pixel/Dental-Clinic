"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/db";
import { failure, handleActionError, success, validationFailure, type ActionResult } from "@/lib/action-result";
import { formToObject, optionalText } from "@/lib/validation";
import { today } from "@/lib/dates";
import { actorFor, getSettings, requirePermission } from "../auth";
import { APPOINTMENT_STATUSES } from "@/lib/appointments";
import {
  bookingSchema,
  changeAppointmentStatus,
  getDentistDay,
  insertAppointment,
  OutsideHoursError,
  rescheduleAppointment,
  rescheduleSchema,
  updateAppointmentNotes,
  type DentistDay,
} from "../services/appointments";
import { duplicateOverride, findDuplicates, insertPatient, medicalSchema, patientSchema, type DuplicateCandidate } from "../services/patients";
import { sendReminderNow } from "../services/reminders";
import { logManualMessage, manualMessageSchema } from "../services/communications";

export type BookingFailureData = { duplicates?: DuplicateCandidate[]; outsideHours?: boolean };

const REGISTRATION_SOURCE: Record<string, string> = { phone: "phone", walk_in: "walk_in", whatsapp: "whatsapp", website: "website", referral: "referral" };

export async function bookAppointment(formData: FormData): Promise<ActionResult<BookingFailureData>> {
  let appointmentId: string;
  try {
    const user = await requirePermission("appointments.manage");
    const settings = await getSettings();
    const raw = formToObject(formData);
    const booking = bookingSchema.safeParse(raw);
    if (!booking.success) return validationFailure(booking.error);
    const clinicToday = today(settings.timezone);

    let newPatient: z.infer<typeof patientSchema> | null = null;
    if (raw.patientMode === "new") {
      await requirePermission("patients.create");
      const parsed = patientSchema.safeParse({
        fullName: raw.newFullName,
        phone: raw.newPhone,
        gender: raw.newGender ?? "",
        registrationDate: clinicToday,
        category: "regular",
        registrationSource: REGISTRATION_SOURCE[booking.data.source] ?? "other",
      });
      if (!parsed.success) {
        const flat = z.flattenError(parsed.error).fieldErrors;
        return failure("Check the new patient's details.", { newFullName: flat.fullName, newPhone: flat.phone, newGender: flat.gender });
      }
      newPatient = parsed.data;
      if (!duplicateOverride.parse(raw.confirmDuplicate)) {
        const duplicates = await findDuplicates(newPatient);
        if (duplicates.length) {
          return { ok: false, error: "This patient may already be registered. Pick the existing record, or confirm that this is a new patient.", data: { duplicates } };
        }
      }
    } else if (!z.uuid().safeParse(raw.patientId).success) {
      return failure("Select a patient.", { patientId: ["Select a patient"] });
    }

    const actor = await actorFor(user);
    appointmentId = await db.transaction(async (tx) => {
      const patientId = newPatient ? (await insertPatient(tx, actor, newPatient, medicalSchema.parse({}), clinicToday)).id : String(raw.patientId);
      return (await insertAppointment(tx, actor, patientId, booking.data, settings)).id;
    });
  } catch (error) {
    if (error instanceof OutsideHoursError) return { ok: false, error: error.message, data: { outsideHours: true } };
    return handleActionError(error);
  }
  revalidatePath("/", "layout");
  redirect(`/appointments/${appointmentId}?booked=1`);
}

export async function rescheduleAppointmentAction(id: string, formData: FormData): Promise<ActionResult<BookingFailureData>> {
  try {
    const user = await requirePermission("appointments.manage");
    const input = rescheduleSchema.safeParse(formToObject(formData));
    if (!input.success) return validationFailure(input.error);
    await rescheduleAppointment(await actorFor(user), id, input.data, await getSettings());
  } catch (error) {
    if (error instanceof OutsideHoursError) return { ok: false, error: error.message, data: { outsideHours: true } };
    return handleActionError(error);
  }
  revalidatePath("/", "layout");
  return success("Appointment rescheduled.");
}

const STATUS_MESSAGES: Record<string, string> = {
  scheduled: "Appointment reinstated.",
  confirmed: "Appointment confirmed.",
  arrived: "Patient checked in. A visit has been opened.",
  in_treatment: "Treatment started.",
  completed: "Appointment completed.",
  cancelled: "Appointment cancelled.",
  no_show: "Marked as no-show.",
};

export async function changeAppointmentStatusAction(id: string, status: string, reason?: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("appointments.manage");
    const next = z.enum(APPOINTMENT_STATUSES).parse(status);
    const why = optionalText(300).parse(reason ?? null);
    await changeAppointmentStatus(await actorFor(user), id, next, await getSettings(), why);
    revalidatePath("/", "layout");
    return success(STATUS_MESSAGES[next]);
  } catch (error) {
    return handleActionError(error);
  }
}

export async function saveAppointmentNotes(id: string, formData: FormData): Promise<ActionResult> {
  try {
    const user = await requirePermission("appointments.manage");
    const notes = optionalText(1000).safeParse(formData.get("notes"));
    if (!notes.success) return failure(notes.error.issues[0].message, { notes: [notes.error.issues[0].message] });
    await updateAppointmentNotes(await actorFor(user), id, notes.data);
  } catch (error) {
    return handleActionError(error);
  }
  revalidatePath(`/appointments/${id}`);
  return success("Notes saved.");
}

export async function sendReminderAction(id: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("appointments.manage");
    const settings = await getSettings();
    await sendReminderNow(await actorFor(user), id, settings);
    revalidatePath(`/appointments/${id}`);
    return success(`Reminder sent by ${settings.reminderChannel === "sms" ? "SMS" : "WhatsApp"}.`);
  } catch (error) {
    return handleActionError(error);
  }
}

/** Records that staff opened a WhatsApp chat (or called) from the app to message the patient themselves. */
export async function logPatientMessage(input: z.input<typeof manualMessageSchema>): Promise<ActionResult> {
  try {
    const user = await requirePermission("patients.view");
    const parsed = manualMessageSchema.safeParse(input);
    if (!parsed.success) return validationFailure(parsed.error);
    await logManualMessage(await actorFor(user), parsed.data);
    revalidatePath("/", "layout");
    return success("Saved to the patient's messages.");
  } catch (error) {
    return handleActionError(error);
  }
}

/** A dentist's day for the booking form, without the appointment that is being moved. */
export async function dentistDay(dentistId: string, date: string, excludeId?: string): Promise<DentistDay> {
  await requirePermission("appointments.view");
  const ids = z.object({ dentistId: z.uuid(), date: z.iso.date(), excludeId: z.uuid().optional() }).parse({ dentistId, date, excludeId });
  return getDentistDay(ids.dentistId, ids.date, await getSettings(), ids.excludeId);
}
