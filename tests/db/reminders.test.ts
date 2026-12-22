import { createHmac } from "node:crypto";
import { sql } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as smsReports from "@/app/api/messages/sms/route";
import * as whatsappReports from "@/app/api/messages/whatsapp/route";
import { db } from "@/lib/db";
import { addDays, zonedToUtc } from "@/lib/dates";
import { messagingStatus, smsConfig, smsSignature, whatsappConfig, whatsappSignature } from "@/server/messaging";
import { changeAppointmentStatus, getAppointment, listAppointments, rescheduleAppointment, rescheduleSchema } from "@/server/services/appointments";
import { listPatientCommunications } from "@/server/services/communications";
import { countUnsentReminders, processDueReminders, sendReminderNow } from "@/server/services/reminders";
import { loadSettings, remindersSchema, updateReminderSettings } from "@/server/services/settings";
import { listPendingTasks } from "@/server/services/tasks";
import { book, openClinic, permissionsOf, refusal, register, type Clinic } from "../support/clinic";

const WHATSAPP = {
  WHATSAPP_ACCESS_TOKEN: "test-token",
  WHATSAPP_PHONE_NUMBER_ID: "555",
  WHATSAPP_TEMPLATE_NAME: "visit_reminder",
  WHATSAPP_TEMPLATE_LANGUAGE: "en",
  WHATSAPP_API_VERSION: "v26.0",
  WHATSAPP_APP_SECRET: "app-secret",
  WHATSAPP_VERIFY_TOKEN: "agreed-token",
};
const SMS_REPORTS = "https://clinic.example.com/api/messages/sms";
const TWILIO = { TWILIO_ACCOUNT_SID: "AC1", TWILIO_AUTH_TOKEN: "secret", TWILIO_FROM_NUMBER: "+12025550123", TWILIO_STATUS_CALLBACK_URL: SMS_REPORTS };

let clinic: Clinic;
const provider = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const configure = (values: Record<string, string>) => Object.entries(values).forEach(([name, value]) => vi.stubEnv(name, value));

async function setReminders(settings: { on: boolean; channel?: string; before?: string[]; otherHours?: string }) {
  const input = {
    remindersEnabled: settings.on ? "on" : "",
    reminderChannel: settings.channel ?? "whatsapp",
    reminderOffsetsMinutes: settings.before ?? ["1440", "120"],
    otherReminderHours: settings.otherHours ?? "",
  };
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

  it("plans a time of the clinic's own, alone or next to the usual ones", async () => {
    configure(WHATSAPP);
    const { id: patientId } = await register(clinic);
    const id = await book(clinic, patientId, { date: addDays(clinic.today, 6), time: "17:00" });
    await setReminders({ on: true, otherHours: "1.5" });
    expect(await planned(id)).toEqual([1440, 120, 90]);
    await setReminders({ on: true, before: [], otherHours: "72" });
    expect(await planned(id)).toEqual([4320]);
    // One hour is among the usual times already: one reminder, not two.
    await setReminders({ on: true, before: ["60"], otherHours: "1" });
    expect(await planned(id)).toEqual([60]);
  });

  it.each([
    ["soon", "Enter a number of hours"],
    ["0.25", "At least 0.5 hours"],
    ["400", "At most 336 hours"],
    ["1.3", "Use whole, half or quarter hours, such as 1.5"],
  ])("does not take %s as a time of its own", (otherReminderHours, message) => {
    const parsed = remindersSchema.safeParse({ remindersEnabled: "", reminderChannel: "sms", reminderOffsetsMinutes: [], otherReminderHours });
    expect(parsed.error?.issues.map((issue) => issue.message)).toEqual([message]);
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
    expect(form.get("StatusCallback")).toBe(SMS_REPORTS);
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

describe("delivery reports", () => {
  const WHATSAPP_REPORTS = "https://clinic.example.com/api/messages/whatsapp";
  type Status = { id: string; status: string; errors?: { code: number; title: string; error_data?: { details: string } }[] };

  /** Sends one automatic reminder for a new booking; the provider takes it as `messageId`. */
  async function remind(messageId: string, days: number, channel: "whatsapp" | "sms" = "whatsapp"): Promise<{ patientId: string; id: string }> {
    configure({ ...WHATSAPP, ...TWILIO });
    await setReminders({ on: true, channel, before: ["1440"] });
    provider.mockImplementation(async () => Response.json({ messages: [{ id: messageId }], sid: messageId }));
    const { id: patientId } = await register(clinic);
    const id = await book(clinic, patientId, { date: addDays(clinic.today, days) });
    await makeDue(id);
    expect(await processDueReminders(clinic.settings)).toMatchObject({ sent: 1 });
    return { patientId, id };
  }

  async function reportWhatsApp(value: { statuses?: Status[]; messages?: unknown[] }, signature?: string | null): Promise<number> {
    const body = JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: "102", changes: [{ field: "messages", value: { messaging_product: "whatsapp", ...value } }] }] });
    const headers = new Headers();
    const signed = signature === undefined ? `sha256=${createHmac("sha256", WHATSAPP.WHATSAPP_APP_SECRET).update(body).digest("hex")}` : signature;
    if (signed) headers.set("x-hub-signature-256", signed);
    return (await whatsappReports.POST(new NextRequest(WHATSAPP_REPORTS, { method: "POST", headers, body }))).status;
  }

  async function reportSms(values: Record<string, string>, signature?: string): Promise<number> {
    const body = new URLSearchParams(values);
    const headers = { "x-twilio-signature": signature ?? smsSignature(smsConfig()!, body) };
    return (await smsReports.POST(new Request(SMS_REPORTS, { method: "POST", headers, body }))).status;
  }

  const outcome = async (id: string) => {
    const { reminders, messages } = (await getAppointment(id))!;
    return { reminder: reminders[0].status, reason: reminders[0].lastError, message: messages[0].status, error: messages[0].error };
  };

  it("needs what the reports need before a provider counts as set up", () => {
    configure({ ...WHATSAPP, WHATSAPP_APP_SECRET: "" });
    expect(messagingStatus()).toMatchObject({ whatsapp: false, error: expect.stringContaining("WHATSAPP_APP_SECRET") });
    vi.unstubAllEnvs();
    configure({ ...TWILIO, TWILIO_STATUS_CALLBACK_URL: "http://clinic.example.com/api/messages/sms" });
    expect(messagingStatus()).toMatchObject({ sms: false, error: expect.stringContaining("https address") });
    configure(TWILIO);
    expect(messagingStatus()).toEqual({ whatsapp: false, sms: true, error: null });
  });

  it("checks signatures the way the providers make them", () => {
    configure({ ...WHATSAPP, ...TWILIO });
    // The first two values come from Twilio's own library, the third from openssl.
    const values = { MessageSid: "SM1", MessageStatus: "undelivered", ErrorCode: "30003", To: "+923009998888", From: "+12025550123", AccountSid: "AC1" };
    expect(smsSignature(smsConfig()!, new URLSearchParams(values))).toBe("qCLXaV/Q3+yp6jM3udR6r1jgVzg=");
    const documented = { CallSid: "CA1234567890ABCDE", Caller: "+14158675310", Digits: "1234", From: "+14158675310", To: "+18005551212" };
    expect(smsSignature({ ...smsConfig()!, authToken: "12345", statusUrl: "https://mycompany.com/myapp.php?foo=1&bar=2" }, new URLSearchParams(documented))).toBe("GvWf1cFY/Q7PnoempGyD5oXAezc=");
    expect(whatsappSignature(whatsappConfig()!, '{"entry":[]}')).toBe("sha256=fe6aaed5aff30b5679e782271914a2287bdd7de6bedb495c95c24ad91e5e3fdb");
  });

  it("answers Meta's handshake only when it knows the agreed token", async () => {
    const handshake = async (token: string) => {
      const response = whatsappReports.GET(new NextRequest(`${WHATSAPP_REPORTS}?hub.mode=subscribe&hub.challenge=1158201444&hub.verify_token=${token}`));
      return [response.status, await response.text()];
    };
    expect(await handshake("agreed-token")).toEqual([403, "Forbidden"]);
    configure(WHATSAPP);
    expect(await handshake("agreed-token")).toEqual([200, "1158201444"]);
    expect(await handshake("guess")).toEqual([403, "Forbidden"]);
  });

  it("marks a WhatsApp message as delivered, whatever is reported after it", async () => {
    const { id, patientId } = await remind("wamid.A", 12);
    expect(await reportWhatsApp({ statuses: [{ id: "wamid.A", status: "sent" }] })).toBe(204);
    expect(await outcome(id)).toMatchObject({ reminder: "sent", message: "sent" });
    // Meta may report a message as read without ever reporting it as delivered.
    expect(await reportWhatsApp({ statuses: [{ id: "wamid.A", status: "read" }] })).toBe(204);
    await reportWhatsApp({ statuses: [{ id: "wamid.A", status: "sent" }, { id: "wamid.A", status: "failed", errors: [{ code: 131000, title: "Something went wrong" }] }] });
    expect(await outcome(id)).toEqual({ reminder: "sent", reason: null, message: "delivered", error: null });
    expect(await listPatientCommunications(patientId)).toMatchObject([{ status: "delivered", error: null }]);
  });

  it("turns a reminder that did not arrive into a task, until the patient has confirmed", async () => {
    const { id } = await remind("wamid.B", 13);
    const task = async () => (await listPendingTasks(await permissionsOf("receptionist"), clinic.settings, clinic.today)).find((t) => t.key === "notReminded")?.count ?? 0;
    const listed = async () => (await listAppointments({ from: clinic.today, to: addDays(clinic.today, 30), status: "not_reminded", page: 1 }, clinic.settings.timezone)).rows.map((a) => a.id);
    const others = await listed();
    expect(await task()).toBe(others.length);
    expect(others).not.toContain(id);

    const errors = [{ code: 131026, title: "Message undeliverable", error_data: { details: "The recipient cannot receive this message." } }];
    expect(await reportWhatsApp({ statuses: [{ id: "wamid.B", status: "failed", errors }] })).toBe(204);
    const reason = "WhatsApp could not deliver the message: The recipient cannot receive this message. (131026)";
    expect(await outcome(id)).toEqual({ reminder: "failed", reason, message: "failed", error: reason });
    expect(await listed()).toEqual([...others, id]);
    expect(await task()).toBe(others.length + 1);

    await changeAppointmentStatus(clinic.owner, id, "confirmed", clinic.settings, null);
    expect(await listed()).toEqual(others);
    expect(await task()).toBe(others.length);
  });

  it("records what Twilio reports about an SMS", async () => {
    const lost = await remind("SM-lost", 14, "sms");
    for (const MessageStatus of ["queued", "sent"]) expect(await reportSms({ MessageSid: "SM-lost", MessageStatus })).toBe(204);
    expect(await outcome(lost.id)).toMatchObject({ reminder: "sent", message: "sent" });
    await reportSms({ MessageSid: "SM-lost", MessageStatus: "undelivered", ErrorCode: "30003" });
    expect(await outcome(lost.id)).toMatchObject({ reminder: "failed", message: "failed", error: "The SMS could not be delivered (Twilio error 30003)." });

    const arrived = await remind("SM-arrived", 15, "sms");
    // Reports can come out of order.
    for (const MessageStatus of ["delivered", "sent"]) await reportSms({ MessageSid: "SM-arrived", MessageStatus });
    expect(await outcome(arrived.id)).toMatchObject({ reminder: "sent", message: "delivered" });
  });

  it("believes nobody but the provider", async () => {
    const { id } = await remind("wamid.C", 16);
    const report = { statuses: [{ id: "wamid.C", status: "delivered" }] };
    for (const signature of [null, "sha256=", `sha256=${"0".repeat(64)}`]) expect(await reportWhatsApp(report, signature)).toBe(403);
    expect(await reportSms({ MessageSid: "wamid.C", MessageStatus: "delivered" }, "AAAAAAAAAAAAAAAAAAAAAAAAAAA=")).toBe(403);
    vi.unstubAllEnvs();
    expect(await reportWhatsApp(report)).toBe(403);
    expect((await smsReports.POST(new Request(SMS_REPORTS, { method: "POST", body: "MessageSid=wamid.C&MessageStatus=delivered" }))).status).toBe(403);
    expect(await outcome(id)).toMatchObject({ reminder: "sent", message: "sent" });
  });

  it("takes reports about other messages without changing anything", async () => {
    const { id } = await remind("wamid.D", 17);
    expect(await reportWhatsApp({ statuses: [{ id: "wamid.someone-else", status: "failed" }] })).toBe(204);
    expect(await reportWhatsApp({ messages: [{ from: "923001234567", id: "wamid.reply", type: "text", text: { body: "OK" } }] })).toBe(204);
    expect(await reportSms({ MessageSid: "SM-someone-else", MessageStatus: "failed" })).toBe(204);
    expect(await outcome(id)).toMatchObject({ reminder: "sent", message: "sent" });
  });
});
