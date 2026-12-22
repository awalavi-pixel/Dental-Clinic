import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { addDays, formatDate } from "@/lib/dates";
import { labStage } from "@/lib/lab";
import { changeAppointmentStatus } from "@/server/services/appointments";
import { listPatientTimeline } from "@/server/services/audit";
import { saveSupplier, setSupplierActive, supplierSchema } from "@/server/services/inventory";
import {
  cancelLabOrder,
  createLabOrder,
  fitLabOrder,
  getLabOrder,
  labOrderEditSchema,
  labSummary,
  lastLaboratory,
  listLabOrders,
  listPatientLabOrders,
  newLabOrderSchema,
  receiveLabOrder,
  sendBackLabOrder,
  updateLabOrder,
  type LabFilters,
} from "@/server/services/lab";
import { archivePatient, mergePatients } from "@/server/services/patients";
import { mayOpenRecord, RECORD_CLOSED, type RecordReader } from "@/server/services/record-access";
import { listPendingTasks } from "@/server/services/tasks";
import { book, hire, openClinic, readerIn, refusal, register, treat, treatmentId, value, type Clinic, type Person } from "../support/clinic";

let clinic: Clinic;
let laboratory: string;

beforeAll(async () => {
  clinic = await openClinic();
  ({ id: laboratory } = await saveSupplier(clinic.owner, null, supplierSchema.parse({ name: "City Dental Laboratory", phone: "0300-5550001" })));
});

const day = (n: number) => addDays(clinic.today, n);
const now = () => ({ today: clinic.today, timeZone: clinic.settings.timezone });

/** Orders a crown, sent today and due in a week unless told otherwise. */
const order = async (patientId: string, details: Record<string, unknown> = {}, actor: Person = clinic.dentist) => {
  const input = newLabOrderSchema.parse({ patientId, dentistId: actor.id, supplierId: laboratory, work: "Crown", teeth: ["36"], shade: "A2", instructions: "", sentOn: clinic.today, dueOn: day(7), ...details });
  return (await createLabOrder(actor, input, clinic.today, crypto.randomUUID())).id;
};
const change = async (id: string, details: Record<string, unknown>) => {
  const o = (await getLabOrder(id, now()))!;
  await updateLabOrder(clinic.dentist, id, labOrderEditSchema.parse({ ...o, teeth: o.toothNumbers, ...details }), clinic.today);
};
const stage = async (id: string) => labStage((await getLabOrder(id, now()))!);
const listed = async (view: LabFilters["view"], reader: RecordReader = clinic.owner, filters: Partial<LabFilters> = {}) => (await listLabOrders({ view, page: 1, ...filters }, reader, now())).rows.map((r) => r.id);

describe("a lab order's form", () => {
  const id = "0b9f1f5e-7a51-4c3e-9d0e-0d6f3b1c2a4d";
  const form = { dentistId: id, supplierId: id, work: " Crown ", teeth: ["36"], shade: "", instructions: "", sentOn: "2026-12-22", dueOn: "2026-12-29" };
  const problems = (schema: typeof labOrderEditSchema | typeof newLabOrderSchema, change: object) => {
    const result = schema.safeParse({ patientId: id, ...form, ...change });
    return result.success ? {} : Object.fromEntries(result.error.issues.map((i) => [i.path.join("."), i.message]));
  };

  it("needs the patient, the dentist, the laboratory, the work and both days", () => {
    expect(problems(newLabOrderSchema, {})).toEqual({});
    expect(Object.keys(problems(newLabOrderSchema, { patientId: "", dentistId: "", supplierId: "", work: " ", sentOn: "", dueOn: "" })).sort()).toEqual(["dentistId", "dueOn", "patientId", "sentOn", "supplierId", "work"]);
    expect(problems(newLabOrderSchema, { teeth: ["99"] })).toEqual({ "teeth.0": "Unknown tooth" });
  });

  it("keeps the days in their order", () => {
    expect(problems(newLabOrderSchema, { dueOn: "2026-12-21" })).toEqual({ dueOn: "Before the day it is sent" });
    expect(problems(labOrderEditSchema, { receivedOn: "2026-12-21" })).toEqual({ receivedOn: "Before the day it was sent" });
    expect(problems(labOrderEditSchema, { fittedOn: "2026-12-30" })).toHaveProperty("receivedOn");
    expect(problems(labOrderEditSchema, { receivedOn: "2026-12-29", fittedOn: "2026-12-28" })).toEqual({ fittedOn: "Before the day it came back" });
    expect(problems(labOrderEditSchema, { receivedOn: "2026-12-29", fittedOn: "2026-12-29" })).toEqual({});
  });
});

describe("lab work", () => {
  it("is followed from the laboratory to the patient, one step after the other", async () => {
    const { id: patientId } = await register(clinic, { fullName: "Bilal Aslam" });
    const id = await order(patientId, { teeth: ["37", "36"] });
    expect(await stage(id)).toBe("at_lab");
    expect(await listed("at_lab")).toContain(id);
    expect(await refusal(fitLabOrder(clinic.dentist, id, clinic.today))).toBe("Not back from the laboratory yet: Crown (36, 37).");

    await receiveLabOrder(clinic.dentist, id, clinic.today);
    expect([await stage(id), await refusal(receiveLabOrder(clinic.dentist, id, clinic.today))]).toEqual(["back", "This work is already back from the laboratory."]);
    await fitLabOrder(clinic.dentist, id, clinic.today);
    expect([await stage(id), await refusal(fitLabOrder(clinic.dentist, id, clinic.today))]).toEqual(["fitted", "Already marked as fitted: Crown (36, 37)."]);
    expect(await listed("finished")).toContain(id);
    expect(await refusal(cancelLabOrder(clinic.dentist, id, "Mistake"))).toBe("This work was already fitted.");

    expect((await listPatientTimeline(patientId, clinic.owner, 10)).filter((e) => e.action.startsWith("lab.")).map((e) => e.summary)).toEqual([
      "Fitted Crown (36, 37) for Bilal Aslam",
      "Received Crown (36, 37) for Bilal Aslam from City Dental Laboratory",
      expect.stringMatching(/^Ordered Crown \(36, 37\) for Bilal Aslam \(ADC-\d+\) from City Dental Laboratory, due back /),
    ]);
  });

  it("can be corrected afterwards, but not into days that have not come", async () => {
    const { id: patientId } = await register(clinic);
    expect(await refusal(order(patientId, { sentOn: day(1), dueOn: day(8) }))).toBe("This day has not come yet");
    const id = await order(patientId, { sentOn: day(-10), dueOn: day(-3) });
    await receiveLabOrder(clinic.dentist, id, clinic.today);
    await change(id, { receivedOn: day(-4), fittedOn: day(-2) });
    expect(await getLabOrder(id, now())).toMatchObject({ receivedOn: day(-4), fittedOn: day(-2) });
    expect(await refusal(change(id, { fittedOn: day(1) }))).toBe("This day has not come yet");
    // Received by mistake: clearing the days puts it back at the laboratory.
    await change(id, { receivedOn: "", fittedOn: "" });
    expect(await stage(id)).toBe("at_lab");

    const { rows } = await db.execute(sql`select changes from audit_logs where entity_id = ${id} and action = 'lab.update' order by at`);
    expect(rows[1].changes).toEqual({ receivedOn: { from: day(-4), to: null }, fittedOn: { from: day(-2), to: null } });
    await change(id, {});
    expect(await value(sql`select count(*)::int from audit_logs where entity_id = ${id} and action = 'lab.update'`)).toBe(2);
    await expect(db.execute(sql`update lab_orders set fitted_on = ${clinic.today} where id = ${id}`)).rejects.toThrow();
  });

  it("goes back to the laboratory with what to correct", async () => {
    const { id: patientId } = await register(clinic);
    const id = await order(patientId, { instructions: "Light contacts", sentOn: day(-8), dueOn: day(-1) });
    const again = { correction: "Open margin", dueOn: day(3) };
    expect(await refusal(sendBackLabOrder(clinic.dentist, id, again, clinic.today))).toMatch(/^Only work that is back/);
    await receiveLabOrder(clinic.dentist, id, clinic.today);
    expect(await refusal(sendBackLabOrder(clinic.dentist, id, { ...again, dueOn: day(-1) }, clinic.today))).toBe("Before today");
    await sendBackLabOrder(clinic.dentist, id, again, clinic.today);
    expect(await getLabOrder(id, now())).toMatchObject({ sentOn: clinic.today, dueOn: day(3), receivedOn: null, instructions: `Light contacts\nSent back ${formatDate(clinic.today)}: Open margin` });
  });

  it("stays on file with the reason when it is cancelled, and then changes no more", async () => {
    const { id: patientId } = await register(clinic);
    const id = await order(patientId);
    await cancelLabOrder(clinic.dentist, id, "Patient moved away");
    expect(await listPatientLabOrders(patientId)).toEqual([expect.objectContaining({ id, cancelReason: "Patient moved away" })]);
    expect(await listed("at_lab")).not.toContain(id);
    expect(await refusal(receiveLabOrder(clinic.dentist, id, clinic.today))).toBe("This lab order was cancelled.");
    expect(await refusal(change(id, { shade: "A3" }))).toBe("This lab order was cancelled.");
    expect(await refusal(cancelLabOrder(clinic.dentist, id, "Again"))).toBe("This lab order was cancelled.");
  });

  it("goes to laboratories the clinic works with; one it left stays on earlier orders", async () => {
    const { id: patientId } = await register(clinic);
    const { id: former } = await saveSupplier(clinic.owner, null, supplierSchema.parse({ name: "Old Laboratory" }));
    const id = await order(patientId, { supplierId: former });
    expect(await lastLaboratory()).toBe(former);
    await setSupplierActive(clinic.owner, former, false);
    expect(await refusal(order(patientId, { supplierId: former }))).toBe("Select an active supplier.");
    await change(id, { shade: "B1" });
    expect(await getLabOrder(id, now())).toMatchObject({ laboratory: "Old Laboratory", shade: "B1" });
  });
});

describe("what needs attention", () => {
  it("is work the laboratory should have returned, and work that waits for a visit", async () => {
    const before = await labSummary(clinic.owner, now());
    const [late, waiting, booked] = [(await register(clinic)).id, (await register(clinic)).id, (await register(clinic, { fullName: "Nadia Baig" })).id];
    const overdue = await order(late, { sentOn: day(-8), dueOn: day(-1) });
    const dueToday = await order(late, { sentOn: day(-8), dueOn: clinic.today });
    const [toBook, ready] = [await order(waiting), await order(booked, { work: "Night guard", teeth: [] })];
    for (const id of [toBook, ready]) await receiveLabOrder(clinic.dentist, id, clinic.today);
    const visits = [await book(clinic, booked, { date: day(5) }), await book(clinic, booked, { date: day(9) })];

    const attention = await listed("attention");
    expect([overdue, dueToday, toBook, ready].map((id) => attention.includes(id))).toEqual([true, false, true, false]);
    expect((await listLabOrders({ view: "back", page: 1, q: "nadia" }, clinic.owner, now())).rows).toEqual([expect.objectContaining({ id: ready, nextVisitId: visits[0] })]);
    expect(await listed("back", clinic.owner, { q: "night guard" })).toEqual([ready]);
    expect(await labSummary(clinic.owner, now())).toEqual({ atLab: before.atLab + 2, late: before.late + 1, back: before.back + 2, toBook: before.toBook + 1 });
    const task = (await listPendingTasks(await readerIn(clinic, "receptionist"), clinic.settings, clinic.today)).find((t) => t.key === "lab");
    expect(task).toMatchObject({ count: before.late + before.toBook + 2, href: "/lab", urgent: true });

    // Visits that fall through leave the work waiting again.
    await changeAppointmentStatus(clinic.owner, visits[0], "cancelled", clinic.settings, "Travelling");
    expect(await getLabOrder(ready, now())).toMatchObject({ nextVisitId: visits[1] });
    await changeAppointmentStatus(clinic.owner, visits[1], "cancelled", clinic.settings, "Travelling");
    expect(await listed("attention")).toContain(ready);

    // Nobody calls a patient whose file is archived.
    await archivePatient(clinic.owner, waiting, "Moved abroad");
    expect(await listed("attention")).not.toContain(toBook);
    expect((await labSummary(clinic.owner, now())).back).toBe(before.back + 1);
  });
});

describe("work fitted at a recorded visit", () => {
  it("is noted with the treatment, or the whole visit is refused", async () => {
    const [{ id: patientId }, { id: other }] = [await register(clinic), await register(clinic)];
    const crown = await treatmentId("Dental Crowns");
    const visit = (fittedLabOrders: string[]) => treat(clinic, patientId, { procedures: [{ treatmentId: crown, teeth: ["36"] }], fittedLabOrders });
    const [mine, theirs] = [await order(patientId), await order(other)];
    await receiveLabOrder(clinic.dentist, theirs, clinic.today);

    expect(await refusal(visit([mine]))).toBe("Not back from the laboratory yet: Crown (36).");
    expect(await refusal(visit([theirs]))).toBe("The lab order was not found for this patient.");
    expect(await value(sql`select count(*)::int from treatment_records where patient_id = ${patientId}`)).toBe(0);

    await receiveLabOrder(clinic.dentist, mine, clinic.today);
    await visit([mine]);
    expect(await getLabOrder(mine, now())).toMatchObject({ fittedOn: clinic.today });
    expect(await stage(theirs)).toBe("back");
  });
});

describe("whose lab work someone sees", () => {
  it("is that of their own patients for a dentist, and all of it for the front desk", async () => {
    const colleague = await hire(clinic.owner, "dentist", { fullName: "Dr. Colleague" });
    const { id: patientId } = await register(clinic);
    const id = await order(patientId);
    const frontDesk = await readerIn(clinic, "receptionist");
    expect([await listed("at_lab", clinic.dentist), await listed("at_lab", colleague), await listed("at_lab", frontDesk)].map((ids) => ids.includes(id))).toEqual([true, false, true]);
    expect(await labSummary(colleague, now())).toEqual({ atLab: 0, late: 0, back: 0, toBook: 0 });
    expect(await refusal(order(patientId, {}, colleague))).toBe(RECORD_CLOSED);
    expect(await refusal(receiveLabOrder(colleague, id, clinic.today))).toBe(RECORD_CLOSED);
    expect(await refusal(cancelLabOrder(colleague, id, "No"))).toBe(RECORD_CLOSED);
  });

  it("opens the patient's record to the dentist the work was ordered by, until it is cancelled", async () => {
    const colleague = await hire(clinic.owner, "dentist", { fullName: "Dr. Second" });
    const { id: patientId } = await register(clinic);
    const id = await order(patientId, { dentistId: colleague.id }, clinic.owner);
    expect(await mayOpenRecord(db, colleague, patientId)).toBe(true);
    await cancelLabOrder(clinic.owner, id, "Not needed");
    expect(await mayOpenRecord(db, colleague, patientId)).toBe(false);
  });

  it("follows the patient when two records are merged", async () => {
    const [{ id: keep }, { id: twin }] = [await register(clinic), await register(clinic)];
    const id = await order(twin);
    await mergePatients(clinic.owner, keep, twin);
    expect((await listPatientLabOrders(keep)).map((o) => o.id)).toEqual([id]);
    expect(await listPatientLabOrders(twin)).toEqual([]);
  });
});
