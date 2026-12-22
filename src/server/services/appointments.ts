import { aliasedTable, and, asc, desc, eq, gte, inArray, isNull, lt, ne, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db, type Transaction } from "@/lib/db";
import {
  appointmentReminders,
  appointments,
  communications,
  doctors,
  followUps,
  patients,
  staff,
  treatments,
  visits,
} from "@/lib/db/schema";
import { UserError } from "@/lib/action-result";
import { formatClock, formatDate, minutesOfDay, rangeToUtc, toZoned, today as todayIn, weekday, zonedToUtc } from "@/lib/dates";
import { checkbox, optionalText, optionalUuid, requiredDate, requiredTime, uuid } from "@/lib/validation";
import { ACTIVE_STATUSES, APPOINTMENT_SOURCES, OPEN_STATUSES, TRANSITIONS, type AppointmentFilter, type AppointmentStatus } from "@/lib/appointments";
import { audit, type Actor } from "./audit";
import { patientTextCondition } from "./search";
import { requireActivePatient } from "./patients";
import type { ClinicSettings } from "./settings";

/* ------------------------------------------------------------- validation */

const slotFields = {
  dentistId: uuid("Select a dentist"),
  date: requiredDate(),
  time: requiredTime(),
  durationMinutes: z.coerce.number({ message: "Choose a duration" }).int().min(5, "At least 5 minutes").max(480, "At most 8 hours"),
  allowOutsideHours: checkbox(),
};

export const bookingSchema = z.object({
  ...slotFields,
  treatmentId: optionalUuid(),
  notes: optionalText(1000),
  source: z.enum(APPOINTMENT_SOURCES),
  followUpId: optionalUuid(),
});

export const rescheduleSchema = z.object(slotFields);

export type BookingInput = z.infer<typeof bookingSchema>;
export type RescheduleInput = z.infer<typeof rescheduleSchema>;

/** The chosen time is outside opening hours or on a closed day; staff may confirm to book anyway. */
export class OutsideHoursError extends UserError {}

const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function assertWithinHours(settings: ClinicSettings, date: string, time: string, minutes: number) {
  const problems: string[] = [];
  if (!settings.workingDays.includes(weekday(date))) problems.push(`the clinic is closed on ${WEEKDAY_NAMES[weekday(date)]}s`);
  const start = minutesOfDay(time);
  if (start < minutesOfDay(settings.openingTime) || start + minutes > minutesOfDay(settings.closingTime)) {
    problems.push(`it is outside opening hours (${formatClock(settings.openingTime)} – ${formatClock(settings.closingTime)})`);
  }
  if (problems.length) throw new OutsideHoursError(`This appointment is not in clinic hours: ${problems.join(" and ")}.`);
}

function slotInstants(settings: ClinicSettings, input: { date: string; time: string; durationMinutes: number }) {
  const startsAt = zonedToUtc(input.date, input.time, settings.timezone);
  return { startsAt, endsAt: new Date(startsAt.getTime() + input.durationMinutes * 60_000) };
}

async function activeDentist(tx: Transaction, dentistId: string) {
  const [dentist] = await tx
    .select({ id: staff.id, name: staff.fullName, accepting: doctors.acceptingAppointments })
    .from(staff)
    .innerJoin(doctors, eq(doctors.staffId, staff.id))
    .where(and(eq(staff.id, dentistId), isNull(staff.deletedAt), ne(staff.employmentStatus, "inactive")));
  if (!dentist) throw new UserError("Select an active dentist.");
  if (!dentist.accepting) throw new UserError(`${dentist.name} is not accepting appointments at the moment.`);
  return dentist;
}

/* -------------------------------------------------------------- reminders */

/** (Re)creates the automatic reminders for an appointment from the clinic's reminder settings. */
async function scheduleReminders(tx: Transaction, appointmentId: string, startsAt: Date, settings: ClinicSettings) {
  await tx
    .update(appointmentReminders)
    .set({ status: "cancelled", processedAt: new Date() })
    .where(and(eq(appointmentReminders.appointmentId, appointmentId), eq(appointmentReminders.status, "pending")));
  if (!settings.remindersEnabled) return;
  const now = Date.now();
  const rows = settings.reminderOffsetsMinutes
    .map((offset) => ({
      appointmentId,
      channel: settings.reminderChannel,
      offsetMinutes: offset,
      scheduledFor: new Date(startsAt.getTime() - offset * 60_000),
    }))
    .filter((r) => r.scheduledFor.getTime() > now);
  if (!rows.length) return;
  await tx
    .insert(appointmentReminders)
    .values(rows)
    .onConflictDoUpdate({
      target: [appointmentReminders.appointmentId, appointmentReminders.channel, appointmentReminders.offsetMinutes],
      set: {
        scheduledFor: sql`excluded.scheduled_for`,
        status: "pending",
        attempts: 0,
        lastError: null,
        communicationId: null,
        processedAt: null,
      },
    });
}

async function cancelReminders(tx: Transaction, appointmentId: string) {
  await tx
    .update(appointmentReminders)
    .set({ status: "cancelled", processedAt: new Date() })
    .where(and(eq(appointmentReminders.appointmentId, appointmentId), eq(appointmentReminders.status, "pending")));
}

/* ------------------------------------------------------------------ writes */

/** Books an appointment inside the caller's transaction. Double booking is rejected by the database. */
export async function insertAppointment(
  tx: Transaction,
  actor: Actor,
  patientId: string,
  input: BookingInput,
  settings: ClinicSettings,
): Promise<{ id: string }> {
  if (input.date < todayIn(settings.timezone)) throw new UserError("Choose today or a future date.");
  if (!input.allowOutsideHours) assertWithinHours(settings, input.date, input.time, input.durationMinutes);
  const patient = await requireActivePatient(tx, patientId);
  const dentist = await activeDentist(tx, input.dentistId);
  if (input.treatmentId) {
    const [t] = await tx.select({ id: treatments.id }).from(treatments).where(eq(treatments.id, input.treatmentId));
    if (!t) throw new UserError("The selected treatment no longer exists.");
  }
  const { startsAt, endsAt } = slotInstants(settings, input);
  const [created] = await tx
    .insert(appointments)
    .values({
      patientId,
      dentistId: input.dentistId,
      treatmentId: input.treatmentId,
      startsAt,
      endsAt,
      notes: input.notes,
      source: input.source,
      followUpId: input.followUpId,
      createdById: actor.id,
    })
    .returning({ id: appointments.id });
  await scheduleReminders(tx, created.id, startsAt, settings);
  if (input.followUpId) {
    await tx
      .update(followUps)
      .set({ status: "completed", completedAt: new Date(), completedById: actor.id, outcome: `Appointment booked for ${formatDate(input.date)} at ${formatClock(input.time)}` })
      .where(and(eq(followUps.id, input.followUpId), eq(followUps.patientId, patientId), eq(followUps.status, "pending")));
  }
  await audit(tx, actor, {
    action: "appointment.create",
    entityType: "appointment",
    entityId: created.id,
    patientId,
    summary: `Booked ${patient.name} (${patient.code}) with ${dentist.name} on ${formatDate(input.date)} at ${formatClock(input.time)}`,
  });
  return created;
}

export async function rescheduleAppointment(actor: Actor, id: string, input: RescheduleInput, settings: ClinicSettings): Promise<void> {
  await db.transaction(async (tx) => {
    const [appt] = await tx.select().from(appointments).where(eq(appointments.id, id)).for("update");
    if (!appt) throw new UserError("Appointment not found.");
    if (appt.status !== "scheduled" && appt.status !== "confirmed") throw new UserError("Only scheduled or confirmed appointments can be rescheduled.");
    if (input.date < todayIn(settings.timezone)) throw new UserError("Choose today or a future date.");
    if (!input.allowOutsideHours) assertWithinHours(settings, input.date, input.time, input.durationMinutes);
    const dentist = await activeDentist(tx, input.dentistId);
    const { startsAt, endsAt } = slotInstants(settings, input);
    await tx
      .update(appointments)
      .set({ startsAt, endsAt, dentistId: input.dentistId, status: "scheduled", confirmedAt: null })
      .where(eq(appointments.id, id));
    await scheduleReminders(tx, id, startsAt, settings);
    const before = toZoned(appt.startsAt, settings.timezone);
    await audit(tx, actor, {
      action: "appointment.reschedule",
      entityType: "appointment",
      entityId: id,
      patientId: appt.patientId,
      summary: `Rescheduled appointment from ${formatDate(before.date)} ${formatClock(before.time)} to ${formatDate(input.date)} ${formatClock(input.time)} with ${dentist.name}`,
      changes: {
        startsAt: { from: appt.startsAt, to: startsAt },
        endsAt: { from: appt.endsAt, to: endsAt },
        dentistId: { from: appt.dentistId, to: input.dentistId },
      },
    });
  });
}

const STATUS_VERB: Record<AppointmentStatus, string> = {
  scheduled: "Reinstated",
  confirmed: "Confirmed",
  arrived: "Checked in",
  in_treatment: "Started treatment for",
  completed: "Completed",
  cancelled: "Cancelled",
  no_show: "Marked as no-show",
};

/**
 * Moves an appointment through its workflow. Checking in (or completing without a check-in) opens a
 * visit for the patient; completing closes it. Reminders stop once the appointment is no longer upcoming.
 */
export async function changeAppointmentStatus(
  actor: Actor,
  id: string,
  next: AppointmentStatus,
  settings: ClinicSettings,
  reason: string | null,
): Promise<void> {
  await db.transaction((tx) => applyAppointmentStatus(tx, actor, id, next, settings, reason));
}

/** changeAppointmentStatus inside the caller's transaction. Returns the appointment's visit, if any. */
export async function applyAppointmentStatus(
  tx: Transaction,
  actor: Actor,
  id: string,
  next: AppointmentStatus,
  settings: ClinicSettings,
  reason: string | null,
): Promise<{ visitId: string | null }> {
  const [appt] = await tx.select().from(appointments).where(eq(appointments.id, id)).for("update");
  if (!appt) throw new UserError("Appointment not found.");
  if (!TRANSITIONS[appt.status].includes(next)) {
    throw new UserError(`A ${appt.status.replace("_", " ")} appointment cannot be changed to ${next.replace("_", " ")}.`);
  }
  const now = new Date();
  const apptDate = toZoned(appt.startsAt, settings.timezone).date;
  const clinicToday = todayIn(settings.timezone);
  if ((next === "arrived" || next === "in_treatment" || next === "completed") && apptDate > clinicToday) {
    throw new UserError("This appointment is on a future date. Reschedule it to today first.");
  }
  if (next === "no_show" && appt.startsAt > now) throw new UserError("An appointment can only be marked as a no-show after its start time.");
  if (next === "cancelled" && !reason) throw new UserError("Give a reason for cancelling.");
  if (next === "scheduled" && appt.startsAt <= now) throw new UserError("This appointment's time has passed. Book a new appointment instead.");

  const update: Partial<typeof appointments.$inferInsert> = { status: next };
  if (next === "confirmed") update.confirmedAt = now;
  if (next === "arrived") update.arrivedAt = now;
  if (next === "in_treatment") update.startedAt = now;
  if (next === "completed") update.completedAt = now;
  if (next === "cancelled") Object.assign(update, { cancelledAt: now, cancelReason: reason });
  if (next === "scheduled") Object.assign(update, { cancelledAt: null, cancelReason: null, confirmedAt: null });

  if (next === "arrived" || next === "in_treatment" || next === "completed") {
    update.visitId = appt.visitId ?? (await openVisit(tx, actor, appt, apptDate, now));
  }
  await tx.update(appointments).set(update).where(eq(appointments.id, id));
  if (next === "completed") {
    await tx.update(visits).set({ status: "completed", checkOutAt: now }).where(and(eq(visits.id, update.visitId!), eq(visits.status, "in_progress")));
  }
  if (next === "scheduled") {
    await scheduleReminders(tx, id, appt.startsAt, settings);
  } else if (next !== "confirmed") {
    await cancelReminders(tx, id);
  }

  const [patient] = await tx.select({ name: patients.fullName, code: patients.patientCode }).from(patients).where(eq(patients.id, appt.patientId));
  const when = toZoned(appt.startsAt, settings.timezone);
  await audit(tx, actor, {
    action: `appointment.${next}`,
    entityType: "appointment",
    entityId: id,
    patientId: appt.patientId,
    summary: `${STATUS_VERB[next]} the appointment of ${patient.name} (${patient.code}) on ${formatDate(when.date)} at ${formatClock(when.time)}${reason ? ` — ${reason}` : ""}`,
    changes: { status: { from: appt.status, to: next } },
  });
  return { visitId: update.visitId ?? appt.visitId };
}

async function openVisit(tx: Transaction, actor: Actor, appt: typeof appointments.$inferSelect, visitDate: string, now: Date): Promise<string> {
  let reason = appt.notes;
  if (appt.treatmentId) {
    const [t] = await tx.select({ name: treatments.name }).from(treatments).where(eq(treatments.id, appt.treatmentId));
    reason = t?.name ?? reason;
  }
  const [visit] = await tx
    .insert(visits)
    .values({ patientId: appt.patientId, appointmentId: appt.id, dentistId: appt.dentistId, visitDate, checkInAt: now, reason, createdById: actor.id })
    .returning({ id: visits.id });
  return visit.id;
}

export async function updateAppointmentNotes(actor: Actor, id: string, notes: string | null): Promise<void> {
  await db.transaction(async (tx) => {
    const [appt] = await tx.select({ patientId: appointments.patientId, notes: appointments.notes }).from(appointments).where(eq(appointments.id, id)).for("update");
    if (!appt) throw new UserError("Appointment not found.");
    await tx.update(appointments).set({ notes }).where(eq(appointments.id, id));
    await audit(tx, actor, {
      action: "appointment.notes",
      entityType: "appointment",
      entityId: id,
      patientId: appt.patientId,
      summary: "Updated appointment notes",
      changes: { notes: { from: appt.notes, to: notes } },
    });
  });
}

/* ------------------------------------------------------------------- reads */

const dentistStaff = aliasedTable(staff, "dentist");

const appointmentColumns = {
  id: appointments.id,
  startsAt: appointments.startsAt,
  endsAt: appointments.endsAt,
  status: appointments.status,
  notes: appointments.notes,
  source: appointments.source,
  visitId: appointments.visitId,
  patientId: patients.id,
  patientName: patients.fullName,
  patientCode: patients.patientCode,
  patientPhone: patients.phone,
  dentistId: dentistStaff.id,
  dentistName: dentistStaff.fullName,
  dentistColor: doctors.calendarColor,
  treatmentName: treatments.name,
};

function appointmentQuery() {
  return db
    .select(appointmentColumns)
    .from(appointments)
    .innerJoin(patients, eq(patients.id, appointments.patientId))
    .innerJoin(dentistStaff, eq(dentistStaff.id, appointments.dentistId))
    .leftJoin(doctors, eq(doctors.staffId, appointments.dentistId))
    .leftJoin(treatments, eq(treatments.id, appointments.treatmentId));
}

export type AppointmentRow = Awaited<ReturnType<typeof listAppointmentsBetween>>[number];

/** Appointments starting in [start, end), for the calendar and the daily schedule. */
export async function listAppointmentsBetween(start: Date, end: Date, options: { dentistId?: string; includeInactive?: boolean } = {}) {
  return appointmentQuery()
    .where(
      and(
        gte(appointments.startsAt, start),
        lt(appointments.startsAt, end),
        options.dentistId ? eq(appointments.dentistId, options.dentistId) : undefined,
        options.includeInactive ? undefined : inArray(appointments.status, ACTIVE_STATUSES),
      ),
    )
    .orderBy(asc(appointments.startsAt), asc(dentistStaff.fullName));
}

export type AppointmentListFilters = {
  from: string;
  to: string;
  dentistId?: string;
  status?: AppointmentFilter;
  q?: string;
  page: number;
};

export const APPOINTMENTS_PAGE_SIZE = 50;

export async function listAppointments(filters: AppointmentListFilters, settings: ClinicSettings) {
  const { start, end } = rangeToUtc(filters.from, filters.to, settings.timezone);
  const conditions: (SQL | undefined)[] = [
    gte(appointments.startsAt, start),
    lt(appointments.startsAt, end),
    filters.dentistId ? eq(appointments.dentistId, filters.dentistId) : undefined,
    filters.status === "open" ? inArray(appointments.status, OPEN_STATUSES) : filters.status ? eq(appointments.status, filters.status) : undefined,
    filters.q ? patientTextCondition(filters.q, { today: todayIn(settings.timezone), timeZone: settings.timezone }) : undefined,
  ];
  const where = and(...conditions);
  const [rows, [{ total }]] = await Promise.all([
    appointmentQuery()
      .where(where)
      .orderBy(asc(appointments.startsAt))
      .limit(APPOINTMENTS_PAGE_SIZE)
      .offset((filters.page - 1) * APPOINTMENTS_PAGE_SIZE),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(appointments)
      .innerJoin(patients, eq(patients.id, appointments.patientId))
      .where(where),
  ]);
  return { rows, total };
}

export async function listPatientAppointments(patientId: string) {
  return appointmentQuery().where(eq(appointments.patientId, patientId)).orderBy(desc(appointments.startsAt)).limit(200);
}

/** The patient's booked appointments that are still ahead, soonest first. */
export async function listUpcomingPatientAppointments(patientId: string) {
  return appointmentQuery()
    .where(and(eq(appointments.patientId, patientId), gte(appointments.startsAt, sql`now()`), inArray(appointments.status, ["scheduled", "confirmed"])))
    .orderBy(asc(appointments.startsAt));
}

export async function getAppointment(id: string) {
  const [row] = await db
    .select({
      ...appointmentColumns,
      treatmentId: appointments.treatmentId,
      followUpId: appointments.followUpId,
      cancelReason: appointments.cancelReason,
      confirmedAt: appointments.confirmedAt,
      arrivedAt: appointments.arrivedAt,
      startedAt: appointments.startedAt,
      completedAt: appointments.completedAt,
      cancelledAt: appointments.cancelledAt,
      createdAt: appointments.createdAt,
      patientWhatsapp: patients.whatsapp,
      patientDeletedAt: patients.deletedAt,
      createdByName: sql<string | null>`(select s.full_name from ${staff} s where s.id = ${appointments.createdById})`,
    })
    .from(appointments)
    .innerJoin(patients, eq(patients.id, appointments.patientId))
    .innerJoin(dentistStaff, eq(dentistStaff.id, appointments.dentistId))
    .leftJoin(doctors, eq(doctors.staffId, appointments.dentistId))
    .leftJoin(treatments, eq(treatments.id, appointments.treatmentId))
    .where(eq(appointments.id, id));
  if (!row) return null;
  const [reminders, messages] = await Promise.all([
    db.select().from(appointmentReminders).where(eq(appointmentReminders.appointmentId, id)).orderBy(asc(appointmentReminders.scheduledFor)),
    db
      .select({
        id: communications.id,
        channel: communications.channel,
        status: communications.status,
        purpose: communications.purpose,
        body: communications.body,
        error: communications.error,
        provider: communications.provider,
        createdAt: communications.createdAt,
        staffName: staff.fullName,
      })
      .from(communications)
      .leftJoin(staff, eq(staff.id, communications.createdById))
      .where(eq(communications.appointmentId, id))
      .orderBy(desc(communications.createdAt)),
  ]);
  return { ...row, reminders, messages };
}

export type AppointmentDetail = NonNullable<Awaited<ReturnType<typeof getAppointment>>>;

/** A dentist's booked time on a date (clinic time), for the booking form's slot picker. */
export async function dentistBusySlots(dentistId: string, date: string, settings: ClinicSettings, excludeId?: string) {
  const { start, end } = rangeToUtc(date, date, settings.timezone);
  const rows = await db
    .select({ id: appointments.id, startsAt: appointments.startsAt, endsAt: appointments.endsAt, patientName: patients.fullName })
    .from(appointments)
    .innerJoin(patients, eq(patients.id, appointments.patientId))
    .where(
      and(
        eq(appointments.dentistId, dentistId),
        gte(appointments.startsAt, start),
        lt(appointments.startsAt, end),
        inArray(appointments.status, ACTIVE_STATUSES),
        excludeId ? ne(appointments.id, excludeId) : undefined,
      ),
    )
    .orderBy(asc(appointments.startsAt));
  return rows.map((r) => ({
    id: r.id,
    patientName: r.patientName,
    start: toZoned(r.startsAt, settings.timezone).time,
    end: toZoned(r.endsAt, settings.timezone).time,
  }));
}

export type BusySlot = Awaited<ReturnType<typeof dentistBusySlots>>[number];

/** Dentists that can be booked, with their calendar colour. */
export async function listBookableDentists() {
  return db
    .select({ id: staff.id, fullName: staff.fullName, color: doctors.calendarColor, accepting: doctors.acceptingAppointments })
    .from(staff)
    .innerJoin(doctors, eq(doctors.staffId, staff.id))
    .where(and(isNull(staff.deletedAt), ne(staff.employmentStatus, "inactive")))
    .orderBy(staff.fullName);
}
