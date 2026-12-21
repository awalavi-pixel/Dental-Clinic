/** Appointment workflow rules shared by the server and the UI. */

export const APPOINTMENT_STATUSES = ["scheduled", "confirmed", "arrived", "in_treatment", "completed", "cancelled", "no_show"] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

export const APPOINTMENT_SOURCES = ["phone", "walk_in", "whatsapp", "in_person", "website", "follow_up", "referral"] as const;

/** Statuses that hold a dentist's time (the database exclusion constraint uses the same rule). */
export const ACTIVE_STATUSES: AppointmentStatus[] = ["scheduled", "confirmed", "arrived", "in_treatment", "completed"];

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

/** Who the clinic expects next today (from a day's appointments in time order): anyone already waiting, else the next booking still to come. */
export function nextPatient<T extends { status: AppointmentStatus; endsAt: Date }>(appointments: T[], now: Date): T | null {
  return appointments.find((a) => a.status === "arrived") ?? appointments.find((a) => (a.status === "scheduled" || a.status === "confirmed") && a.endsAt > now) ?? null;
}
