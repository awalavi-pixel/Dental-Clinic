import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { addDays, toZoned, zonedToUtc } from "@/lib/dates";
import { isClinicOpen } from "@/server/queries/shell";
import { changeAppointmentStatus, getDentistDay, OutsideHoursError, rescheduleAppointment, rescheduleSchema } from "@/server/services/appointments";
import { countBookedOnDaysOff, dayOffSchema, listComingDaysOff, listDaysOff, removeDayOff, saveDayOff } from "@/server/services/days-off";
import { bookingsToConfirm, listPendingTasks } from "@/server/services/tasks";
import { book, hire, openClinic, readerIn, refusal, register, value, type Clinic } from "../support/clinic";

let clinic: Clinic;
let patientId: string;

beforeAll(async () => {
  clinic = await openClinic();
  patientId = (await register(clinic)).id;
});

const day = (n: number) => addDays(clinic.today, n);
const enter = (details: { who?: string; from: string; to?: string; reason?: string }, id: string | null = null) =>
  saveDayOff(clinic.owner, id, dayOffSchema.parse({ who: "clinic", to: details.from, reason: "Holiday", ...details }), clinic.settings.timezone);

describe("days off", () => {
  it("stop bookings by mistake: for everyone when the clinic is closed, for one dentist on leave", async () => {
    await enter({ from: day(20), reason: "Eid-ul-Fitr" });
    await enter({ who: clinic.dentist.id, from: day(22), to: day(24), reason: "Annual leave" });

    await expect(book(clinic, patientId, { date: day(20) })).rejects.toThrow(OutsideHoursError);
    expect(await refusal(book(clinic, patientId, { date: day(20), dentistId: clinic.owner.id }))).toMatch(/^The clinic is closed on .* \(Eid-ul-Fitr\)\.$/);
    expect(await refusal(book(clinic, patientId, { date: day(24) }))).toMatch(/^Dr\. Test Dentist is away from .* \(Annual leave\)\.$/);
    await book(clinic, patientId, { date: day(21) });
    await book(clinic, patientId, { date: day(23), dentistId: clinic.owner.id });
    await book(clinic, patientId, { date: day(25) });

    // The form knows before anything is sent.
    expect(await getDentistDay(clinic.dentist.id, day(23), clinic.settings)).toEqual({ busy: [], closed: expect.stringContaining("Annual leave") });
    expect(await getDentistDay(clinic.owner.id, day(23), clinic.settings)).toMatchObject({ busy: [{ start: "12:00" }], closed: null });
  });

  it("can be booked when staff say so, and count as something to move", async () => {
    const before = await countBookedOnDaysOff(clinic.settings.timezone);
    const id = await book(clinic, patientId, { date: day(24), allowOutsideHours: "on" });
    expect(await countBookedOnDaysOff(clinic.settings.timezone)).toBe(before + 1);
    const tasks = await listPendingTasks(await readerIn(clinic, "receptionist"), clinic.settings, clinic.today);
    expect(tasks.find((t) => t.key === "daysOff")).toMatchObject({ count: before + 1, href: "/calendar/days-off" });

    const move = (details: object) =>
      rescheduleAppointment(clinic.owner, id, rescheduleSchema.parse({ dentistId: clinic.dentist.id, date: day(24), time: "15:00", durationMinutes: 30, ...details }), clinic.settings);
    expect(await refusal(move({ date: day(20) }))).toMatch(/Eid-ul-Fitr/);
    await move({ date: day(26) });
    expect(await countBookedOnDaysOff(clinic.settings.timezone)).toBe(before);
  });

  it("tell how many appointments are in the way, whichever is entered first", async () => {
    const ids = [await book(clinic, patientId, { date: day(30) }), await book(clinic, patientId, { date: day(31) }), await book(clinic, patientId, { date: day(31), dentistId: clinic.owner.id })];
    expect((await enter({ who: clinic.dentist.id, from: day(30), to: day(31) })).booked).toBe(2);
    const { id, booked } = await enter({ from: day(31), reason: "Public holiday" });
    expect(booked).toBe(2);
    // A holiday that follows the moon moves by a day.
    expect(await enter({ from: day(32), reason: "Public holiday" }, id)).toEqual({ id, booked: 0 });
    expect((await listComingDaysOff(clinic.today, clinic.settings.timezone)).find((d) => d.id === id)).toMatchObject({ from: day(32), to: day(32), dentistName: null, booked: 0 });

    await changeAppointmentStatus(clinic.owner, ids[0], "cancelled", clinic.settings, "Dentist on leave");
    expect((await listDaysOff({ from: day(30), to: day(30) }, clinic.dentist.id)).map((d) => d.reason)).toEqual(["Holiday"]);
    expect((await listComingDaysOff(clinic.today, clinic.settings.timezone)).find((d) => d.from === day(30))).toMatchObject({ booked: 1 });
  });

  it("are left out when looking for the next working day, and close the clinic today", async () => {
    const { id: tomorrow } = await enter({ from: day(1), to: day(2) });
    await book(clinic, patientId, { date: day(3) });
    expect(await bookingsToConfirm(clinic.settings, clinic.today)).toMatchObject({ count: 1, href: expect.stringContaining(`from=${day(3)}`) });
    await removeDayOff(clinic.owner, tomorrow);
    expect(await bookingsToConfirm(clinic.settings, clinic.today)).toMatchObject({ count: 0, dayName: "tomorrow" });

    const noon = zonedToUtc(day(4), "12:00", clinic.settings.timezone);
    expect(toZoned(noon, clinic.settings.timezone).time).toBe("12:00");
    expect(await isClinicOpen(clinic.settings, noon)).toBe(true);
    const leave = await enter({ who: clinic.dentist.id, from: day(4) });
    expect(await isClinicOpen(clinic.settings, noon)).toBe(true);
    const closure = await enter({ from: day(4) });
    expect(await isClinicOpen(clinic.settings, noon)).toBe(false);
    await removeDayOff(clinic.owner, leave.id);
    await removeDayOff(clinic.owner, closure.id);
  });

  it("are checked, and leave a trace of who entered, changed and removed them", async () => {
    const receptionist = await hire(clinic.owner, "receptionist");
    expect(await refusal(enter({ who: receptionist.id, from: day(40) }))).toBe("Choose a dentist of this clinic.");
    const problems = (details: object) => dayOffSchema.safeParse({ who: "clinic", from: day(40), to: day(40), reason: "Holiday", ...details }).error?.issues.map((i) => [i.path[0], i.message]);
    expect(problems({ to: day(39) })).toEqual([["to", "Must not be before the first day"]]);
    expect(problems({ to: day(406) })).toEqual([["to", "At most one year"]]);
    expect(problems({ who: undefined, reason: " " })).toEqual([["who", "Choose who is away"], ["reason", "Required"]]);

    const { id } = await enter({ from: day(40), reason: "Painting" });
    await enter({ from: day(40), reason: "Painting" }, id);
    await enter({ from: day(41), reason: "Painting" }, id);
    await removeDayOff(clinic.owner, id);
    expect(await refusal(removeDayOff(clinic.owner, id))).toBe("These days off no longer exist.");
    expect(await value(sql`select string_agg(action, ', ' order by id) from audit_logs where entity_id = ${id}`)).toBe("day_off.create, day_off.update, day_off.delete");
  });
});
