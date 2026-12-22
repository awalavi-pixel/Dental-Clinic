import { sql } from "drizzle-orm";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { addDays, zonedToUtc } from "@/lib/dates";
import { changeAppointmentStatus, getAppointment, rescheduleAppointment, rescheduleSchema } from "@/server/services/appointments";
import { listPatientCommunications } from "@/server/services/communications";
import { countUnsentReminders, processDueReminders, sendReminderNow } from "@/server/services/reminders";
import { loadSettings, remindersSchema, updateReminderSettings } from "@/server/services/settings";
import { book, openClinic, refusal, register, type Clinic } from "../support/clinic";

const WHATSAPP = { WHATSAPP_ACCESS_TOKEN: "test-token", WHATSAPP_PHONE_NUMBER_ID: "555", WHATSAPP_TEMPLATE_NAME: "visit_reminder", WHATSAPP_TEMPLATE_LANGUAGE: "en", WHATSAPP_API_VERSION: "v26.0" };
const TWILIO = { TWILIO_ACCOUNT_SID: "AC1", TWILIO_AUTH_TOKEN: "secret", TWILIO_FROM_NUMBER: "+12025550123" };

let clinic: Clinic;
const provider = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const configure = (values: Record<string, string>) => Object.entries(values).forEach(([name, value]) => vi.stubEnv(name, value));

async function setReminders(settings: { on: boolean; channel?: string; before?: string[] }) {
  const input = { remindersEnabled: settings.on ? "on" : "", reminderChannel: settings.channel ?? "whatsapp", reminderOffsetsMinutes: settings.before ?? ["1440", "120"] };
  await updateReminderSettings(clinic.owner, remindersSchema.parse(input));
  clinic.settings = await loadSettings();
}

const planned = async (id: string) => (await getAppointment(id))!.reminders.filter((r) => r.status === "pending").map((r) => r.offsetMinutes).sort((a, b) => b - a);
/** Makes the appointment's waiting reminders due now. */
const makeDue = (id: string) => db.execute(sql`update appointment_reminders set scheduled_for = now() - interval '1 minute' where appointment_id = ${id} and status = 'pending'`);
const statuses = async (id: string) => (await getAppointment(id))!.reminders.map((r) => r.status);

beforeAll(async () => {
  clinic = await openClinic();
});
beforeEach(() => {
  provider.mockReset();
  provider.mockImplementation(async () => Response.json({ messages: [{ id: "wamid.1" }], sid: "SM1" }));
  vi.stubGlobal("fetch", provider);
});
afterEach(async () => {
  await db.execute(sql`update appointment_reminders set status = 'cancelled' where status = 'pending'`);
  vi.unstubAllEnvs();
});

describe("planning", () => {
  it("cannot be switched on without a provider, or with half of its settings", async () => {
    expect(await refusal(setReminders({ on: true }))).toMatch(/not configured/);
    configure({ WHATSAPP_ACCESS_TOKEN: "only-this" });
    expect(await refusal(setReminders({ on: true }))).toMatch(/partly configured/);
  });

  it("plans a reminder for each lead time that is still ahead, and follows the appointment", async () => {
    configure(WHATSAPP);
    await setReminders({ on: true });
    const { id: patientId } = await register(clinic);
    const id = await book(clinic, patientId, { date: addDays(clinic.today, 3) });
    expect(await planned(id)).toEqual([1440, 120]);

    const move = { dentistId: clinic.dentist.id, date: addDays(clinic.today, 5), time: "15:00", durationMinutes: 30 };
    await rescheduleAppointment(clinic.owner, id, rescheduleSchema.parse(move), clinic.settings);
    const start = zonedToUtc(move.date, move.time, clinic.settings.timezone).getTime();
    const waiting = (await getAppointment(id))!.reminders.filter((r) => r.status === "pending");
    expect(waiting.map((r) => r.scheduledFor.getTime())).toEqual([start - 1440 * 60_000, start - 120 * 60_000]);

    await changeAppointmentStatus(clinic.owner, id, "cancelled", clinic.settings, "Test");
    expect(await planned(id)).toEqual([]);
    await changeAppointmentStatus(clinic.owner, id, "scheduled", clinic.settings, null);
    expect(await planned(id)).toEqual([1440, 120]);
  });

  it("plans again for every booking when the settings change", async () => {
    configure({ ...WHATSAPP, ...TWILIO });
    await setReminders({ on: true });
    const { id: patientId } = await register(clinic);
    const id = await book(clinic, patientId, { date: addDays(clinic.today, 4), time: "14:00" });
    await setReminders({ on: true, channel: "sms", before: ["2880", "60"] });
    expect(await planned(id)).toEqual([2880, 60]);
    expect((await getAppointment(id))!.reminders.filter((r) => r.status === "pending").every((r) => r.channel === "sms")).toBe(true);
    await setReminders({ on: false, channel: "sms", before: ["2880", "60"] });
    expect(await planned(id)).toEqual([]);
  });

  it("plans nothing for a lead time that has already passed", async () => {
    configure(WHATSAPP);
    await setReminders({ on: true, before: ["2880", "60"] });
    const { id: patientId } = await register(clinic);
    // Tomorrow at 11 PM is less than two days and more than an hour away, whatever the time is now.
    expect(await planned(await book(clinic, patientId, { time: "23:00", allowOutsideHours: "on" }))).toEqual([60]);
  });
});

describe("sending", () => {
  it("sends the approved WhatsApp template to the patient's WhatsApp number and logs it", async () => {
    configure(WHATSAPP);
    await setReminders({ on: true, before: ["1440"] });
    const { id: patientId } = await register(clinic, { fullName: "Ayesha Khan", phone: "0300-1112222", whatsapp: "0334-5556666" });
    const date = addDays(clinic.today, 6);
    const id = await book(clinic, patientId, { date, time: "18:30" });
    await makeDue(id);
    expect(await processDueReminders(clinic.settings)).toEqual({ sent: 1, failed: 0, skipped: 0, retrying: 0 });
    const [url, init] = provider.mock.calls[0];
    expect(url).toBe("https://graph.facebook.com/v26.0/555/messages");
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer test-token");
    const body = JSON.parse(init.body as string);
    expect(body).toMatchObject({ to: "923345556666", type: "template", template: { name: "visit_reminder", language: { code: "en" } } });
    expect(body.template.components[0].parameters.map((p: { text: string }) => p.text)).toEqual(["Ayesha Khan", "ARFEEN DENTAL CARE", expect.stringMatching(/\d{4}$/), "6:30 PM", "Dr. Test Dentist", "0334-3538315"]);
    expect(await statuses(id)).toEqual(["sent"]);
    expect(await listPatientCommunications(patientId)).toMatchObject([{ channel: "whatsapp", purpose: "appointment_reminder", status: "sent" }]);
    // Nothing left to send.
    expect(await processDueReminders(clinic.settings)).toEqual({ sent: 0, failed: 0, skipped: 0, retrying: 0 });
  });

  it("sends each reminder once, even when two runs overlap", async () => {
    configure(TWILIO);
    await setReminders({ on: true, channel: "sms", before: ["1440"] });
    const { id: patientId } = await register(clinic, { fullName: "Sana Mirza", phone: "0300-9998888" });
    const ids = [];
    for (const time of ["12:00", "13:00", "14:00", "15:00"]) ids.push(await book(clinic, patientId, { date: addDays(clinic.today, 7), time }));
    for (const id of ids) await makeDue(id);
    const runs = await Promise.all([processDueReminders(clinic.settings), processDueReminders(clinic.settings), processDueReminders(clinic.settings)]);
    expect(runs.reduce((sum, r) => sum + r.sent, 0)).toBe(4);
    expect(provider).toHaveBeenCalledTimes(4);
    const form = new URLSearchParams(String(provider.mock.calls[0][1].body));
    expect(form.get("To")).toBe("+923009998888");
    expect(form.get("Body")).toMatch(/^Assalam-o-Alaikum Sana Mirza, this is a reminder .* ARFEEN DENTAL CARE .* Dr\. Test Dentist/);
    expect(form.get("Body")).not.toMatch(/[{}]/);
  });

  it("tries three times, then reports the failure", async () => {
    configure(WHATSAPP);
    await setReminders({ on: true, before: ["1440"] });
    provider.mockImplementation(async () => Response.json({ error: { message: "Recipient not on WhatsApp" } }, { status: 400 }));
    const { id: patientId } = await register(clinic);
    const id = await book(clinic, patientId, { date: addDays(clinic.today, 8) });
    await makeDue(id);
    const outcomes = [];
    for (let run = 0; run < 3; run++) {
      const { retrying, failed } = await processDueReminders(clinic.settings);
      outcomes.push([retrying, failed]);
      // Within ten minutes of an attempt nothing is tried again.
      expect(await processDueReminders(clinic.settings)).toMatchObject({ retrying: 0, failed: 0 });
      await db.execute(sql`update appointment_reminders set processed_at = now() - interval '11 minutes' where appointment_id = ${id}`);
    }
    expect(outcomes).toEqual([[1, 0], [1, 0], [0, 1]]);
    expect(await listPatientCommunications(patientId)).toMatchObject([{ status: "failed", error: expect.stringContaining("Recipient not on WhatsApp") }]);
  });

  it("does not remind about an appointment that has begun or was cancelled in the meantime", async () => {
    configure(WHATSAPP);
    await setReminders({ on: true, before: ["1440"] });
    const { id: patientId } = await register(clinic);
    const id = await book(clinic, patientId, { date: addDays(clinic.today, 9) });
    await makeDue(id);
    await db.execute(sql`update appointments set starts_at = now() - interval '5 minutes', ends_at = now() + interval '25 minutes' where id = ${id}`);
    expect(await processDueReminders(clinic.settings)).toMatchObject({ sent: 0, skipped: 1 });
    expect(provider).not.toHaveBeenCalled();
  });

  it("notices when the scheduler is not running", async () => {
    configure(WHATSAPP);
    await setReminders({ on: true, before: ["1440"] });
    const { id: patientId } = await register(clinic);
    const id = await book(clinic, patientId, { date: addDays(clinic.today, 10) });
    expect(await countUnsentReminders()).toBe(0);
    await db.execute(sql`update appointment_reminders set scheduled_for = now() - interval '31 minutes' where appointment_id = ${id}`);
    expect(await countUnsentReminders()).toBe(1);
  });

  it("sends one at once when staff ask for it, and says so when sending is not set up", async () => {
    const { id: patientId } = await register(clinic);
    const id = await book(clinic, patientId, { date: addDays(clinic.today, 11) });
    expect(await refusal(sendReminderNow(clinic.owner, id, clinic.settings))).toMatch(/not configured/);
    configure(WHATSAPP);
    await sendReminderNow(clinic.owner, id, clinic.settings);
    expect(await listPatientCommunications(patientId)).toMatchObject([{ status: "sent", purpose: "appointment_reminder" }]);
    provider.mockImplementation(async () => new Response("Bad gateway", { status: 502 }));
    expect(await refusal(sendReminderNow(clinic.owner, id, clinic.settings))).toMatch(/HTTP 502/);
  });
});
