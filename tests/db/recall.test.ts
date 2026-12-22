import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { communications, patients } from "@/lib/db/schema";
import { addDays, addMonths, zonedToUtc } from "@/lib/dates";
import { changeAppointmentStatus } from "@/server/services/appointments";
import { listPatientTimeline } from "@/server/services/audit";
import { logManualMessage } from "@/server/services/communications";
import { completeFollowUp, createFollowUp, listPatientFollowUps, newFollowUpSchema } from "@/server/services/followups";
import { saveSupplier, supplierSchema } from "@/server/services/inventory";
import { cancelLabOrder, createLabOrder, newLabOrderSchema } from "@/server/services/lab";
import { archivePatient, getPatient, markInactive, patientSchema, restorePatient, updatePatient } from "@/server/services/patients";
import { listRecall, type RecallFilters } from "@/server/services/recall";
import { templatesSchema } from "@/server/services/settings";
import { listPendingTasks } from "@/server/services/tasks";
import { createPlan, listPatientPlans, planSchema, setPlanItemCancelled, setPlanStatus } from "@/server/services/treatment-plans";
import { book, hire, openClinic, readerIn, refusal, register, treat, treatmentId, type Clinic } from "../support/clinic";

let clinic: Clinic;
let consultation: string;

beforeAll(async () => {
  clinic = await openClinic();
  consultation = await treatmentId("Consultation");
});

const monthsAgo = (n: number) => addMonths(clinic.today, -n);
const daysAgo = (n: number) => addDays(clinic.today, -n);
const recall = async (filters: Partial<RecallFilters> = {}, inactivePatientMonths = 12) => listRecall({ page: 1, ...filters }, { ...clinic.settings, inactivePatientMonths }, clinic.today);
const listed = async (id: string, filters: Partial<RecallFilters> = {}, months?: number) => (await recall(filters, months)).rows.find((r) => r.id === id);

/** A patient registered two years ago whose only visit was on the given day. */
async function seenOn(day: string, details: Record<string, unknown> = {}) {
  const { id } = await register(clinic, { registrationDate: monthsAgo(24), ...details });
  await treat(clinic, id, { performedOn: day, procedures: [{ treatmentId: consultation }] });
  return id;
}

/** A plan of two procedures which the patient has agreed to. */
async function agreePlan(patientId: string) {
  const plan = planSchema.parse({ title: "Two crowns", dentistId: clinic.dentist.id, items: ["16", "26"].map((tooth) => ({ description: "Dental Crowns", teeth: [tooth], estimatedCost: "10000", phase: 1 })) });
  const { id } = await createPlan(clinic.dentist, patientId, plan, clinic.settings);
  await setPlanStatus(clinic.dentist, id, "accepted");
  return id;
}

describe("patients not seen for a while", () => {
  it("lists them once the months in the settings have passed, with their last visit", async () => {
    const id = await seenOn(monthsAgo(13));
    expect(await listed(id)).toMatchObject({ absent: true, treatmentLeft: false, lastSeen: monthsAgo(13), lastVisitOn: monthsAgo(13), lastDentist: clinic.dentist.name, dentistId: clinic.dentist.id, contactedAt: null });
    expect(await listed(id, {}, 14)).toBeUndefined();

    const recent = await seenOn(monthsAgo(12));
    expect(await listed(recent)).toBeUndefined();
    expect(await listed(recent, {}, 11)).toBeDefined();
  });

  it("counts from the registration of a patient who never had a visit", async () => {
    const { id } = await register(clinic, { registrationDate: monthsAgo(15) });
    expect(await listed(id)).toMatchObject({ lastSeen: monthsAgo(15), lastVisitOn: null, lastDentist: null, dentistId: clinic.dentist.id });
    const { id: newcomer } = await register(clinic);
    expect(await listed(newcomer)).toBeUndefined();
  });
});

describe("treatment not finished", () => {
  it("lists a patient whose agreed plan has something left to do, whenever they were last in", async () => {
    const id = await seenOn(daysAgo(3));
    const planId = await agreePlan(id);
    expect(await listed(id)).toMatchObject({ treatmentLeft: true, absent: false });
    expect(await listed(id, { why: "treatment" })).toBeDefined();
    expect(await listed(id, { why: "absent" })).toBeUndefined();

    const [{ items }] = (await listPatientPlans(id)).filter((p) => p.id === planId);
    await setPlanItemCancelled(clinic.dentist, items[0].id, true);
    expect(await listed(id)).toBeDefined();
    await setPlanItemCancelled(clinic.dentist, items[1].id, true);
    expect(await listed(id)).toBeUndefined();
  });

  it("leaves out a plan nobody agreed to, and patients who are here today", async () => {
    const id = await seenOn(daysAgo(3));
    const plan = planSchema.parse({ title: "Whitening", dentistId: null, items: [{ description: "Teeth Whitening", teeth: [], estimatedCost: "0", phase: 1 }] });
    await createPlan(clinic.dentist, id, plan, clinic.settings);
    expect(await listed(id)).toBeUndefined();

    const here = await seenOn(clinic.today);
    await agreePlan(here);
    expect(await listed(here)).toBeUndefined();
  });

  it("is on the dashboard of those who make the calls, with the same number as the list", async () => {
    const { total } = await recall({ why: "treatment" });
    const task = async (role: "receptionist" | "accountant") => (await listPendingTasks(await readerIn(clinic, role), clinic.settings, clinic.today)).find((t) => t.key === "recall");
    await agreePlan(await seenOn(daysAgo(5)));
    expect(await task("receptionist")).toMatchObject({ count: total + 1, href: "/follow-ups?view=recall&why=treatment" });
    expect(await task("accountant")).toBeUndefined();
  });
});

describe("who is left out", () => {
  it("a patient with a visit booked, until it is cancelled", async () => {
    const id = await seenOn(monthsAgo(14));
    const visit = await book(clinic, id);
    expect(await listed(id)).toBeUndefined();
    await changeAppointmentStatus(clinic.owner, visit, "cancelled", clinic.settings, "Patient asked to cancel");
    expect(await listed(id)).toBeDefined();
  });

  it("a patient with an open follow-up, until it is done", async () => {
    const id = await seenOn(monthsAgo(14));
    await createFollowUp(clinic.owner, newFollowUpSchema.parse({ patientId: id, dueDate: addDays(clinic.today, 30), reason: "Call again", priority: "normal", notes: "", dentistId: "", treatmentId: "" }), clinic.today);
    expect(await listed(id)).toBeUndefined();
    const [followUp] = await listPatientFollowUps(id);
    await completeFollowUp(clinic.owner, followUp.id, "No answer");
    expect(await listed(id)).toBeDefined();
  });

  it("a patient whose lab work is on its way, until it is cancelled", async () => {
    const id = await seenOn(monthsAgo(14));
    const { id: supplierId } = await saveSupplier(clinic.owner, null, supplierSchema.parse({ name: "City Dental Laboratory" }));
    const order = newLabOrderSchema.parse({ patientId: id, dentistId: clinic.dentist.id, supplierId, work: "Crown", teeth: ["36"], shade: "", instructions: "", sentOn: clinic.today, dueOn: addDays(clinic.today, 7) });
    const { id: orderId } = await createLabOrder(clinic.dentist, order, clinic.today, crypto.randomUUID());
    expect(await listed(id)).toBeUndefined();
    await cancelLabOrder(clinic.dentist, orderId, "Patient changed their mind");
    expect(await listed(id)).toBeDefined();
  });

  it("an archived patient, until the file is restored", async () => {
    const id = await seenOn(monthsAgo(14));
    await archivePatient(clinic.owner, id, "Registered by mistake");
    expect(await listed(id)).toBeUndefined();
    await restorePatient(clinic.owner, id);
    expect(await listed(id)).toBeDefined();
  });
});

describe("contacting a patient", () => {
  const contact = (patientId: string, body: string) => logManualMessage(clinic.owner, { patientId, channel: "phone", purpose: "recall", body });

  it("remembers the last contact, and puts those not contacted yet first", async () => {
    const called = await seenOn(monthsAgo(13), { fullName: "Called Before" });
    const other = await seenOn(monthsAgo(16), { fullName: "Called Before Too" });
    await contact(called, "No answer");
    await contact(called, "Will call back");
    expect(await listed(called, { contact: "made" })).toMatchObject({ contactChannel: "phone", contactNote: "Will call back" });
    expect(await listed(called, { contact: "none" })).toBeUndefined();
    expect(await listed(other, { contact: "none" })).toBeDefined();
    expect((await recall({ q: "Called Before" })).rows.map((r) => r.id)).toEqual([other, called]);

    await contact(other, "No answer");
    expect((await recall({ q: "Called Before" })).rows.map((r) => r.id)).toEqual([called, other]);
  });

  it("counts only contacts made to bring them back, since their last visit", async () => {
    const id = await seenOn(monthsAgo(13));
    await logManualMessage(clinic.owner, { patientId: id, channel: "whatsapp", purpose: "payment_reminder", body: "Balance" });
    const before = zonedToUtc(monthsAgo(14), "12:00", clinic.settings.timezone);
    await db.insert(communications).values({ patientId: id, channel: "phone", purpose: "recall", body: "Will come next month", status: "logged", createdAt: before });
    expect(await listed(id)).toMatchObject({ contactedAt: null });
  });
});

describe("the message text", () => {
  const problems = (whatsappRecallTemplate: string) => templatesSchema.safeParse({ ...clinic.settings, whatsappRecallTemplate }).error?.issues.map((issue) => [issue.path[0], issue.message]) ?? [];

  it("still has to say something to a patient without a visit on record", () => {
    expect(problems(clinic.settings.whatsappRecallTemplate)).toEqual([]);
    expect(problems("Dear {patient}, please call {phone}")).toEqual([]);
    expect(problems("Dear {patient}, we last saw you on {last_visit}, please call {phone}")).toEqual([["whatsappRecallTemplate", expect.stringContaining("in a sentence of its own")]]);
  });
});

describe("marking a patient inactive", () => {
  const status = async (id: string) => (await db.select({ status: patients.status, reason: patients.inactiveReason }).from(patients).where(eq(patients.id, id)))[0];

  it("takes them off the list with the reason on their file, until they book again", async () => {
    const id = await seenOn(monthsAgo(14));
    await markInactive(clinic.owner, id, "Moved to Lahore");
    expect(await listed(id)).toBeUndefined();
    expect(await status(id)).toEqual({ status: "inactive", reason: "Moved to Lahore" });
    expect(await refusal(markInactive(clinic.owner, id, "Moved to Lahore"))).toBe("This patient is already marked as inactive.");

    await book(clinic, id);
    expect(await status(id)).toEqual({ status: "active", reason: null });
    const entries = (await listPatientTimeline(id, clinic.owner, 20)).map((e) => e.summary).join("\n");
    expect(entries).toMatch(/as inactive: Moved to Lahore/);
    expect(entries).toMatch(/is an active patient again/);
  });

  it("ends as well when they walk in for treatment", async () => {
    const id = await seenOn(monthsAgo(14));
    await markInactive(clinic.owner, id, "Moved to Lahore");
    await treat(clinic, id, { procedures: [{ treatmentId: consultation }] });
    expect(await status(id)).toEqual({ status: "active", reason: null });
  });

  it("can be changed on the patient's form, where an active patient has no reason", async () => {
    const id = await seenOn(monthsAgo(14));
    const save = async (details: object) => updatePatient(clinic.owner, id, patientSchema.parse({ ...(await getPatient(id)), ...details }), null, clinic.today);
    await save({ status: "inactive", inactiveReason: "Moved to Lahore" });
    expect(await status(id)).toEqual({ status: "inactive", reason: "Moved to Lahore" });
    await save({ status: "active" });
    expect(await status(id)).toEqual({ status: "active", reason: null });
  });
});

describe("searching the list", () => {
  it("finds a patient by name or phone, and the patients of a dentist", async () => {
    const colleague = await hire(clinic.owner, "dentist", { fullName: "Dr. Test Colleague" });
    const mine = await seenOn(monthsAgo(13), { fullName: "Recall Search", phone: "0301-7654321" });
    const theirs = (await register(clinic, { fullName: "Recall Search Two", registrationDate: monthsAgo(13), assignedDentistId: colleague.id })).id;
    const found = async (filters: Partial<RecallFilters>) => (await recall(filters)).rows.map((r) => r.id);
    expect((await found({ q: "recall search" })).sort()).toEqual([mine, theirs].sort());
    expect(await found({ q: "7654321" })).toEqual([mine]);
    expect(await found({ dentistId: colleague.id })).toEqual([theirs]);
  });

  it("counts every match, also those on other pages", async () => {
    const { rows, total } = await recall();
    expect(total).toBe(rows.length);
    expect((await recall({ page: 2 })).total).toBe(total);
    expect((await recall({ page: 2 })).rows).toEqual([]);
    const { rows: counted } = await db.execute(sql`select count(*)::int as n from patients where status = 'active'`);
    expect(total).toBeLessThan(Number(counted[0].n));
  });
});
