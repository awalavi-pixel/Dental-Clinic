/** Appointment workflow rules shared by the server and the UI. */
import { minutesOfDay, toZoned } from "./dates";

export const APPOINTMENT_STATUSES = ["scheduled", "confirmed", "arrived", "in_treatment", "completed", "cancelled", "no_show"] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

export const APPOINTMENT_SOURCES = ["phone", "walk_in", "whatsapp", "in_person", "website", "follow_up", "referral"] as const;

/** Statuses that hold a dentist's time (the database exclusion constraint uses the same rule). */
export const ACTIVE_STATUSES: AppointmentStatus[] = ["scheduled", "confirmed", "arrived", "in_treatment", "completed"];

/** Statuses still waiting for an outcome. */
export const OPEN_STATUSES: AppointmentStatus[] = ["scheduled", "confirmed", "arrived", "in_treatment"];

/**
 * Appointment list filters beyond the stored status: "open" is anything still waiting for an outcome,
 * "not_reminded" a booking nobody has confirmed whose reminder did not reach the patient.
 */
export const APPOINTMENT_FILTERS = ["open", "not_reminded", ...APPOINTMENT_STATUSES] as const;
export type AppointmentFilter = (typeof APPOINTMENT_FILTERS)[number];

/** Allowed status changes. Cancelled and no-show appointments can be reinstated while the slot is free. */
export const TRANSITIONS: Record<AppointmentStatus, AppointmentStatus[]> = {
  scheduled: ["confirmed", "arrived", "completed", "cancelled", "no_show"],
  confirmed: ["arrived", "completed", "cancelled", "no_show"],
  arrived: ["in_treatment", "completed", "cancelled"],
  in_treatment: ["completed"],
  completed: [],
  cancelled: ["scheduled"],
  no_show: ["scheduled"],
};

/** What the buttons on an appointment go by, at the time of `now`. */
export function actionable(a: { id: string; status: AppointmentStatus; dentistId: string; startsAt: Date; endsAt: Date }, now: Date, timeZone: string) {
  const { date, time } = toZoned(a.startsAt, timeZone);
  return {
    id: a.id,
    status: a.status,
    dentistId: a.dentistId,
    date,
    time,
    durationMinutes: Math.round((a.endsAt.getTime() - a.startsAt.getTime()) / 60_000),
    started: a.startsAt <= now,
    future: date > toZoned(now, timeZone).date,
  };
}
export type ActionableAppointment = ReturnType<typeof actionable>;

/** What moving an appointment to another time needs to know about the clinic. */
export function rescheduleContext(
  settings: { openingTime: string; closingTime: string; slotMinutes: number; timezone: string },
  dentists: { id: string; fullName: string; accepting: boolean }[],
  now: Date,
) {
  const { date, time } = toZoned(now, settings.timezone);
  return { dentists, hours: { opening: settings.openingTime, closing: settings.closingTime, step: settings.slotMinutes }, today: date, nowMinutes: minutesOfDay(time) };
}
export type RescheduleContext = ReturnType<typeof rescheduleContext>;

/** The part of a long day to show: from the last appointment before the first one still open, in time order. */
export function scheduleWindow<T extends { status: AppointmentStatus }>(appointments: T[], size: number): T[] {
  const firstOpen = appointments.findIndex((a) => OPEN_STATUSES.includes(a.status));
  const start = firstOpen === -1 ? appointments.length - size : Math.min(firstOpen - 1, appointments.length - size);
  return appointments.slice(Math.max(start, 0), Math.max(start, 0) + size);
}

/** Who the clinic expects next today (from a day's appointments in time order): anyone already waiting, else the next booking still to come. */
export function nextPatient<T extends { status: AppointmentStatus; endsAt: Date }>(appointments: T[], now: Date): T | null {
  return appointments.find((a) => a.status === "arrived") ?? appointments.find((a) => (a.status === "scheduled" || a.status === "confirmed") && a.endsAt > now) ?? null;
}
