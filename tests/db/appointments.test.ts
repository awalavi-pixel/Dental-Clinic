import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { addDays, rangeToUtc, zonedToUtc } from "@/lib/dates";
import type { AppointmentStatus } from "@/lib/appointments";
import { changeAppointmentStatus, dentistBusySlots, getAppointment, listAppointments, listAppointmentsBetween, OutsideHoursError, rescheduleAppointment, rescheduleSchema, updateAppointmentNotes } from "@/server/services/appointments";
import { listPatientVisits } from "@/server/services/clinical";
import { createFollowUp, listPatientFollowUps, newFollowUpSchema } from "@/server/services/followups";
import { book, hire, openClinic, permissionsOf, refusal, register, treatmentId, value, type Clinic } from "../support/clinic";

let clinic: Clinic;
let tomorrow: string;
let patient: { id: string; patientCode: string };

beforeAll(async () => {
  clinic = await openClinic();
  tomorrow = addDays(clinic.today, 1);
  patient = await register(clinic, { fullName: "Appointment Patient" });
});

const move = (id: string, details: Record<string, unknown>) =>
  rescheduleAppointment(clinic.owner, id, rescheduleSchema.parse({ dentistId: clinic.dentist.id, date: tomorrow, time: "12:00", durationMinutes: 30, ...details }), clinic.settings);
const change = (id: string, status: AppointmentStatus, reason: string | null = null) => changeAppointmentStatus(clinic.owner, id, status, clinic.settings, reason);

/** An appointment that began half an hour ago: booked for the future, then moved in the database, as booking in the past is refused. */
async function startedAppointment(details: Record<string, unknown> = {}): Promise<string> {
  const dentist = await hire(clinic.owner, "dentist");
  const id = await book(clinic, patient.id, { dentistId: dentist.id, ...details });
  await db.execute(sql`update appointments set starts_at = now() - interval '30 minutes', ends_at = now() where id = ${id}`);
  return id;
}

describe("booking", () => {
  it("keeps the clinic's time zone, the treatment and who booked it", async () => {
    const id = await book(clinic, patient.id, { date: tomorrow, time: "11:30", durationMinutes: 45, treatmentId: await treatmentId("Teeth Whitening"), notes: "Sensitive teeth" });
    const saved = await getAppointment(id);
    expect(saved).toMatchObject({ status: "scheduled", treatmentName: "Teeth Whitening", notes: "Sensitive teeth", dentistName: "Dr. Test Dentist", createdByName: "Dr. Test Owner", patientCode: patient.patientCode });
    // Karachi is five hours ahead of UTC.
    expect(saved?.startsAt.toISOString()).toBe(`${tomorrow}T06:30:00.000Z`);
    expect(saved?.endsAt.toISOString()).toBe(`${tomorrow}T07:15:00.000Z`);
    const { start, end } = rangeToUtc(tomorrow, tomorrow, clinic.settings.timezone);
    expect((await listAppointmentsBetween(start, end)).map((a) => a.id)).toContain(id);
    expect(await dentistBusySlots(clinic.dentist.id, tomorrow, clinic.settings)).toContainEqual({ id, patientName: "Appointment Patient", start: "11:30", end: "12:15" });
  });

  it("never books a dentist twice at the same time", async () => {
    const day = addDays(clinic.today, 2);
    await book(clinic, patient.id, { date: day, time: "14:00", durationMinutes: 60 });
    const clash = /already has an appointment at that time/;
    expect(await refusal(book(clinic, patient.id, { date: day, time: "14:30" }))).toMatch(clash);
    expect(await refusal(book(clinic, patient.id, { date: day, time: "13:45" }))).toMatch(clash);
    // Back to back is fine, and so is another dentist.
    await book(clinic, patient.id, { date: day, time: "15:00" });
    await book(clinic, patient.id, { date: day, time: "13:30" });
    await book(clinic, patient.id, { date: day, time: "14:00", dentistId: clinic.owner.id });
  });

  it("gives a free time to one of several people booking it at the same moment", async () => {
    const day = addDays(clinic.today, 3);
    const attempts = await Promise.allSettled(Array.from({ length: 6 }, () => book(clinic, patient.id, { date: day, time: "16:00" })));
    expect(attempts.filter((a) => a.status === "fulfilled")).toHaveLength(1);
    expect(await dentistBusySlots(clinic.dentist.id, day, clinic.settings)).toHaveLength(1);
  });

  it("frees the time of a cancelled appointment", async () => {
    const day = addDays(clinic.today, 4);
    const first = await book(clinic, patient.id, { date: day });
    await change(first, "cancelled", "Patient is travelling");
    const second = await book(clinic, patient.id, { date: day });
    expect(await refusal(change(first, "scheduled"))).toMatch(/already has an appointment/);
    await change(second, "cancelled", "Test");
    await change(first, "scheduled");
    expect(await getAppointment(first)).toMatchObject({ status: "scheduled", cancelReason: null, cancelledAt: null });
  });

  it("asks before booking outside opening hours or on a closed day", async () => {
    const early = book(clinic, patient.id, { date: addDays(clinic.today, 5), time: "10:00" });
    await expect(early).rejects.toThrow(OutsideHoursError);
    expect(await refusal(book(clinic, patient.id, { date: addDays(clinic.today, 5), time: "21:15", durationMinutes: 30 }))).toMatch(/11:30 AM – 9:30 PM/);
    const closed = { ...clinic, settings: { ...clinic.settings, workingDays: [] } };
    expect(await refusal(book(closed, patient.id, { date: addDays(clinic.today, 5) }))).toMatch(/the clinic is closed on/);
    await book(clinic, patient.id, { date: addDays(clinic.today, 5), time: "10:00", allowOutsideHours: "on" });
  });

  it("refuses past days and dentists who cannot take the booking", async () => {
    const away = await hire(clinic.owner, "dentist", { fullName: "Dr. Away", acceptingAppointments: "" });
    const receptionist = await hire(clinic.owner, "receptionist");
    expect(await refusal(book(clinic, patient.id, { date: addDays(clinic.today, -1) }))).toMatch(/today or a future date/);
    expect(await refusal(book(clinic, patient.id, { dentistId: away.id }))).toMatch(/Dr. Away is not accepting/);
    expect(await refusal(book(clinic, patient.id, { dentistId: receptionist.id }))).toMatch(/active dentist/);
  });

  it("completes the follow-up it was booked for", async () => {
    const { id: followUpId } = await createFollowUp(clinic.owner, newFollowUpSchema.parse({ patientId: patient.id, dueDate: tomorrow, reason: "Check the crown", priority: "normal" }), clinic.today);
    await book(clinic, patient.id, { date: addDays(clinic.today, 6), followUpId });
    expect((await listPatientFollowUps(patient.id)).find((f) => f.id === followUpId)).toMatchObject({ status: "completed", outcome: expect.stringContaining("Appointment booked for") });
  });
});

describe("rescheduling", () => {
  it("moves the appointment, asks for a new confirmation and logs both times", async () => {
    const id = await book(clinic, patient.id, { date: addDays(clinic.today, 7) });
    await change(id, "confirmed");
    await move(id, { date: addDays(clinic.today, 8), time: "17:15", durationMinutes: 60 });
    const saved = await getAppointment(id);
    expect(saved).toMatchObject({ status: "scheduled", confirmedAt: null });
    expect(saved?.startsAt).toEqual(zonedToUtc(addDays(clinic.today, 8), "17:15", clinic.settings.timezone));
    expect(await value(sql`select summary from audit_logs where entity_id = ${id} and action = 'appointment.reschedule'`)).toMatch(/from .* 12:00 PM to .* 5:15 PM/);
  });

  it("cannot take a time that is already booked, or move an appointment that is over", async () => {
    const day = addDays(clinic.today, 9);
    await book(clinic, patient.id, { date: day, time: "12:00" });
    const id = await book(clinic, patient.id, { date: day, time: "13:00" });
    expect(await refusal(move(id, { date: day, time: "12:15" }))).toMatch(/already has an appointment/);
    await change(id, "cancelled", "Test");
    expect(await refusal(move(id, { date: day, time: "15:00" }))).toMatch(/Only scheduled or confirmed/);
  });
});

describe("a visit from arrival to completion", () => {
  it("opens one visit on arrival and closes it at the end", async () => {
    const person = await register(clinic, { fullName: "Visiting Patient" });
    const dentist = await hire(clinic.owner, "dentist", { fullName: "Dr. Visit" });
    const id = await book(clinic, person.id, { dentistId: dentist.id, date: clinic.today, time: "00:00", allowOutsideHours: "on", treatmentId: await treatmentId("Scaling & Polishing") });
    await change(id, "arrived");
    expect(await listPatientVisits(person.id)).toMatchObject([{ status: "in_progress", visitDate: clinic.today, reason: "Scaling & Polishing", dentistName: "Dr. Visit", appointmentId: id }]);
    await change(id, "in_treatment");
    await change(id, "completed");
    const [visit, ...others] = await listPatientVisits(person.id);
    expect(others).toEqual([]);
    expect(visit).toMatchObject({ status: "completed", checkInAt: expect.any(Date), checkOutAt: expect.any(Date) });
    const saved = await getAppointment(id);
    expect(saved).toMatchObject({ status: "completed", visitId: visit.id, arrivedAt: expect.any(Date), startedAt: expect.any(Date), completedAt: expect.any(Date) });
    expect(await refusal(change(id, "scheduled"))).toMatch(/cannot be changed/);
  });

  it("follows the rules of each step", async () => {
    const upcoming = await book(clinic, patient.id, { date: addDays(clinic.today, 10) });
    expect(await refusal(change(upcoming, "arrived"))).toMatch(/future date/);
    expect(await refusal(change(upcoming, "no_show"))).toMatch(/after its start time/);
    expect(await refusal(change(upcoming, "cancelled"))).toMatch(/reason/);
    const missed = await startedAppointment();
    await change(missed, "no_show");
    expect(await getAppointment(missed)).toMatchObject({ status: "no_show", visitId: null });
    expect(await refusal(change(missed, "scheduled"))).toMatch(/time has passed/);
  });

  it("logs every step with who did it", async () => {
    const id = await startedAppointment();
    await change(id, "arrived");
    await updateAppointmentNotes(clinic.dentist, id, "Bring the old X-ray");
    const { rows } = await db.execute(sql`select action, staff_name from audit_logs where entity_id = ${id} order by at, id`);
    expect(rows).toEqual([
      { action: "appointment.create", staff_name: "Dr. Test Owner" },
      { action: "appointment.arrived", staff_name: "Dr. Test Owner" },
      { action: "appointment.notes", staff_name: "Dr. Test Dentist" },
    ]);
  });
});

it("filters the list by day, dentist, status and patient", async () => {
  const day = addDays(clinic.today, 20);
  const person = await register(clinic, { fullName: "Listed Patient", phone: "0333-4445556" });
  const mine = await book(clinic, person.id, { date: day, time: "12:00" });
  const theirs = await book(clinic, patient.id, { date: day, time: "12:00", dentistId: clinic.owner.id });
  await change(theirs, "confirmed");
  const ctx = { permissions: await permissionsOf("receptionist"), today: clinic.today, timeZone: clinic.settings.timezone };
  const ids = async (filters: object) => (await listAppointments({ from: day, to: day, page: 1, ...filters }, ctx)).rows.map((r) => r.id);
  expect((await ids({})).sort()).toEqual([mine, theirs].sort());
  expect(await ids({ dentistId: clinic.owner.id })).toEqual([theirs]);
  expect(await ids({ status: "confirmed" })).toEqual([theirs]);
  expect(await ids({ q: "listed" })).toEqual([mine]);
  expect(await ids({ q: "+92 333 4445556" })).toEqual([mine]);
  expect(await ids({ from: addDays(day, 1), to: addDays(day, 1) })).toEqual([]);
});
