import { beforeAll, describe, expect, it } from "vitest";
import { addDays } from "@/lib/dates";
import { changeAppointmentStatus, getAppointment } from "@/server/services/appointments";
import { getInvoice } from "@/server/services/billing-reads";
import { completeTreatmentRecord, listPatientVisits, listTreatmentRecords, recordSchema } from "@/server/services/clinical";
import { getChart, getChartHistory, listToothTreatments, toothUpdateSchema, updateTooth } from "@/server/services/dental-chart";
import { cancelFollowUp, completeFollowUp, createFollowUp, followUpSummary, listPatientFollowUps, newFollowUpSchema, updateFollowUp, followUpEditSchema } from "@/server/services/followups";
import { getPatientStats } from "@/server/services/patients";
import { cancelPrescription, createPrescription, getPrescription, newPrescriptionSchema, saveTemplate, templateSchema } from "@/server/services/prescriptions";
import { createPlan, listOpenPlanItems, listPatientPlans, planSchema, setPlanItemCancelled, setPlanStatus, updatePlan } from "@/server/services/treatment-plans";
import { createTreatment, deleteTreatment, listActiveTreatments, listCatalogue, treatmentSchema, updateTreatment } from "@/server/services/treatments";
import { book, openClinic, refusal, register, treat, treatmentId, type Clinic } from "../support/clinic";

let clinic: Clinic;
const treatment: Record<"filling" | "rootCanal" | "crown" | "scaling" | "extraction", string> = { filling: "", rootCanal: "", crown: "", scaling: "", extraction: "" };

beforeAll(async () => {
  clinic = await openClinic();
  treatment.filling = await treatmentId("Teeth Filling");
  treatment.rootCanal = await treatmentId("Root Canal Treatment");
  treatment.crown = await treatmentId("Dental Crowns");
  treatment.scaling = await treatmentId("Scaling & Polishing");
  treatment.extraction = await treatmentId("Tooth Extraction");
});

const chartOf = async (patientId: string) => Object.fromEntries((await getChart(patientId)).map((t) => [t.tooth, t.surfaces.length ? `${t.condition} ${t.surfaces.join("")}` : t.condition]));

describe("the treatment catalogue", () => {
  const entry = (details: object = {}) => treatmentSchema.parse({ name: "Night guard", category: "other", isActive: "on", ...details });
  const offered = async () => (await listActiveTreatments()).find((t) => t.name === "Night guard");

  it("offers a treatment with its price, duration and dentist until it is retired", async () => {
    await createTreatment(clinic.owner, entry({ standardPrice: "12,500", durationMinutes: "45", defaultDentistId: clinic.dentist.id }));
    expect(await offered()).toMatchObject({ standardPrice: "12500.00", durationMinutes: 45, defaultDentistId: clinic.dentist.id });
    expect((await listCatalogue()).find((t) => t.name === "Night guard")).toMatchObject({ dentistName: "Dr. Test Dentist", timesPerformed: 0 });
    await updateTreatment(clinic.owner, (await offered())!.id, entry({ isActive: undefined }));
    expect(await offered()).toBeUndefined();
  });

  it("deletes only what nothing refers to", async () => {
    await deleteTreatment(clinic.owner, await treatmentId("Night guard"));
    expect((await listCatalogue()).map((t) => t.name)).not.toContain("Night guard");
    await book(clinic, (await register(clinic, { fullName: "Booked Aligners" })).id, { treatmentId: await treatmentId("Aligners") });
    expect(await refusal(deleteTreatment(clinic.owner, await treatmentId("Aligners")))).toContain("cannot be deleted");
  });
});

describe("recording a visit", () => {
  it("saves treatment, chart, invoice, payment, follow-up and the finished appointment in one step", async () => {
    const { id: patientId } = await register(clinic, { fullName: "Whole Visit" });
    const appointmentId = await book(clinic, patientId, { date: clinic.today, time: "00:00", allowOutsideHours: "on" });
    await changeAppointmentStatus(clinic.owner, appointmentId, "arrived", clinic.settings, null);
    const [{ id: visitId }] = await listPatientVisits(patientId);

    const saved = await treat(clinic, patientId, {
      visitId,
      reason: "Pain on chewing",
      findings: "Deep caries on 36",
      diagnosis: "Irreversible pulpitis",
      procedures: [
        { treatmentId: treatment.rootCanal, teeth: ["36"], unitPrice: "15,000", discountKind: "fixed", discountValue: "2000", observations: "Three canals", procedureNotes: "Rotary files", materials: "Gutta-percha" },
        { treatmentId: treatment.filling, teeth: ["12", "11"], surfaces: ["M", "O"], unitPrice: "3000", quantity: 2 },
      ],
      billing: { invoiceDiscountKind: "percent", invoiceDiscountValue: "10", discountReason: "Regular patient", discountAuthorizedById: clinic.owner.id, amountReceived: "10000", paymentMethod: "cash" },
      followUp: { dueDate: addDays(clinic.today, 14), reason: "Crown on 36", priority: "high" },
    });

    expect(saved.visitId).toBe(visitId);
    const [visit, ...others] = await listPatientVisits(patientId);
    expect(others).toEqual([]);
    expect(visit).toMatchObject({ status: "completed", appointmentId, appointmentStartsAt: expect.any(Date), reason: "Pain on chewing", clinicalFindings: "Deep caries on 36", diagnosis: "Irreversible pulpitis", nextVisitDate: addDays(clinic.today, 14), dentistName: "Dr. Test Dentist" });
    expect(visit.records).toMatchObject([
      { treatmentName: "Root Canal Treatment", toothNumbers: ["36"], cost: "15000.00", clinicalObservations: "Three canals", procedureNotes: "Rotary files", materialsUsed: "Gutta-percha" },
      { treatmentName: "Teeth Filling", toothNumbers: ["12", "11"], cost: "6000.00" },
    ]);
    // 15,000 − 2,000 + 6,000 = 19,000, less 10%.
    expect(await getInvoice(saved.invoiceId!)).toMatchObject({ subtotal: "21000.00", itemDiscountTotal: "2000.00", invoiceDiscountAmount: "1900.00", total: "17100.00", amountPaid: "10000.00", balance: "7100.00", status: "partially_paid", visitId });
    expect(await chartOf(patientId)).toEqual({ "36": "root_canal", "12": "filled MO", "11": "filled MO" });
    expect(await listPatientFollowUps(patientId)).toMatchObject([{ status: "pending", dueDate: addDays(clinic.today, 14), reason: "Crown on 36", priority: "high", treatmentName: "Root Canal Treatment" }]);
    expect(await getAppointment(appointmentId)).toMatchObject({ status: "completed" });
    expect(await getPatientStats(patientId)).toMatchObject({ totalVisits: 1, treatments: 2, outstanding: "7100.00" });
  });

  it("saves nothing at all when one part is refused", async () => {
    const { id: patientId } = await register(clinic);
    const visit = { procedures: [{ treatmentId: treatment.filling, teeth: ["36"], surfaces: ["O" as const], unitPrice: "3000" }], billing: { paymentMethod: "cash" as const, amountReceived: "3000.01" } };
    expect(await refusal(treat(clinic, patientId, visit))).toMatch(/more than the balance/);
    expect(await listPatientVisits(patientId)).toEqual([]);
    expect(await getChart(patientId)).toEqual([]);
    expect(await getPatientStats(patientId)).toMatchObject({ treatments: 0, billed: "0" });
  });

  it("needs a tooth for treatment done on a tooth, and refuses teeth that do not exist", async () => {
    const { id: patientId } = await register(clinic);
    expect(await refusal(treat(clinic, patientId, { procedures: [{ treatmentId: treatment.crown }] }))).toMatch(/Select the tooth for Dental Crowns/);
    await treat(clinic, patientId, { procedures: [{ treatmentId: treatment.scaling }] });
    const wrong = recordSchema.safeParse({ patientId, dentistId: clinic.dentist.id, performedOn: clinic.today, billing: null, followUp: null, completeVisit: true, procedures: [{ treatmentId: treatment.crown, teeth: ["99"], surfaces: [], status: "completed", quantity: 1, unitPrice: "0" }] });
    expect(wrong.error?.issues[0].message).toBe("Unknown tooth");
  });

  it("puts everything done on one day into the same open visit", async () => {
    const { id: patientId } = await register(clinic);
    await treat(clinic, patientId, { completeVisit: false, procedures: [{ treatmentId: treatment.scaling }] });
    await treat(clinic, patientId, { procedures: [{ treatmentId: treatment.filling, teeth: ["21"] }] });
    const visits = await listPatientVisits(patientId);
    expect(visits).toHaveLength(1);
    expect(visits[0].records.map((r) => r.treatmentName)).toEqual(["Scaling & Polishing", "Teeth Filling"]);
  });

  it("takes treatment from past days, not from the future", async () => {
    const { id: patientId } = await register(clinic);
    await treat(clinic, patientId, { performedOn: addDays(clinic.today, -30), procedures: [{ treatmentId: treatment.scaling }] });
    expect(await listPatientVisits(patientId)).toMatchObject([{ visitDate: addDays(clinic.today, -30), status: "completed", checkOutAt: null }]);
    expect(await refusal(treat(clinic, patientId, { performedOn: addDays(clinic.today, 1), procedures: [{ treatmentId: treatment.scaling }] }))).toMatch(/future/);
  });

  it("lists treatments by name, dentist, period and whether they are invoiced", async () => {
    const { id: patientId } = await register(clinic, { fullName: "Listed Treatments" });
    await treat(clinic, patientId, { performedOn: addDays(clinic.today, -200), procedures: [{ treatmentId: treatment.extraction, teeth: ["48"], unitPrice: "2500" }] });
    const list = async (filters: object) => (await listTreatmentRecords({ awaitingInvoice: false, page: 1, q: "Listed Treatments", ...filters }, clinic.dentist)).summary;
    expect(await list({})).toMatchObject({ total: 1, value: "2500.00", patients: 1 });
    expect(await list({ awaitingInvoice: true })).toMatchObject({ total: 1 });
    expect(await list({ dentistId: clinic.owner.id })).toMatchObject({ total: 0 });
    expect(await list({ from: addDays(clinic.today, -10) })).toMatchObject({ total: 0 });
    expect(await list({ q: "extraction", treatmentId: treatment.extraction })).toMatchObject({ total: 1 });
    // A treatment's name finds that treatment, not everything else its patients had done.
    await treat(clinic, patientId, { procedures: [{ treatmentId: treatment.scaling }] });
    expect(await list({})).toMatchObject({ total: 2 });
    expect(await list({ q: "tooth extraction", from: addDays(clinic.today, -200) })).toMatchObject({ total: 1 });
  });
});

describe("the dental chart", () => {
  it("changes when treatment is completed, not when it is started", async () => {
    const { id: patientId } = await register(clinic);
    await treat(clinic, patientId, { procedures: [{ treatmentId: treatment.rootCanal, teeth: ["26"], status: "in_progress" }] });
    expect(await getChart(patientId)).toEqual([]);
    const [visit] = await listPatientVisits(patientId);
    await completeTreatmentRecord(clinic.dentist, visit.records[0].id);
    expect(await chartOf(patientId)).toEqual({ "26": "root_canal" });
    expect(await refusal(completeTreatmentRecord(clinic.dentist, visit.records[0].id))).toMatch(/already completed/);
  });

  it("keeps the whole history of a tooth, with who recorded what", async () => {
    const { id: patientId } = await register(clinic);
    const examine = (condition: string, surfaces: string[] = [], notes = "") => updateTooth(clinic.dentist, patientId, toothUpdateSchema.parse({ tooth: "36", finding: { condition, surfaces, notes }, planned: null }), clinic.settings);
    await examine("decayed", ["O"], "Seen on X-ray");
    await treat(clinic, patientId, { procedures: [{ treatmentId: treatment.filling, teeth: ["36"], surfaces: ["O"] }] });
    // Another filling on the same tooth adds its surface to the first.
    await treat(clinic, patientId, { procedures: [{ treatmentId: treatment.filling, teeth: ["36"], surfaces: ["D"] }] });
    await treat(clinic, patientId, { procedures: [{ treatmentId: treatment.crown, teeth: ["36"] }] });
    expect(await chartOf(patientId)).toEqual({ "36": "crown" });
    const history = (await getChartHistory(patientId)).reverse();
    expect(history.map((h) => [h.previousCondition, h.condition, h.surfaces.join(""), h.treatmentName])).toEqual([
      [null, "decayed", "O", null],
      ["decayed", "filled", "O", "Teeth Filling"],
      ["filled", "filled", "OD", "Teeth Filling"],
      ["filled", "crown", "", "Dental Crowns"],
    ]);
    expect(history[0]).toMatchObject({ notes: "Seen on X-ray", recordedBy: "Dr. Test Dentist" });
  });
});

describe("planning treatment on the chart", () => {
  const note = (patientId: string, tooth: string, finding: object | null, treatmentId?: string) =>
    updateTooth(clinic.dentist, patientId, toothUpdateSchema.parse({ tooth, finding: finding && { surfaces: [], notes: "", ...finding }, planned: treatmentId ? { treatmentId, estimatedCost: "7000" } : null }), clinic.settings);

  it("collects what is planned tooth by tooth in one proposal, and leaves the condition alone", async () => {
    const { id: patientId } = await register(clinic);
    await note(patientId, "36", { condition: "decayed", surfaces: ["O"] }, treatment.filling);
    await note(patientId, "46", null, treatment.crown);
    expect(await chartOf(patientId)).toEqual({ "36": "decayed O" });
    const plans = await listPatientPlans(patientId);
    expect(plans).toMatchObject([{ status: "proposed", dentistName: "Dr. Test Dentist", estimate: "14000.00" }]);
    expect(plans[0].items.map((i) => [i.description, i.toothNumbers.join()])).toEqual([["Teeth Filling", "36"], ["Dental Crowns", "46"]]);

    // What the patient has accepted stays as it is: the next finding starts a new proposal.
    await setPlanStatus(clinic.dentist, plans[0].id, "accepted");
    await note(patientId, "11", null, treatment.crown);
    expect((await listPatientPlans(patientId)).map((p) => [p.status, p.items.length])).toEqual([["proposed", 1], ["accepted", 2]]);
  });

  it("tells planned from carried out, tooth by tooth", async () => {
    const { id: patientId } = await register(clinic);
    await note(patientId, "36", null, treatment.rootCanal);
    const [planned] = await listOpenPlanItems(patientId);
    expect(await listToothTreatments(patientId)).toEqual([]);
    await treat(clinic, patientId, { procedures: [{ treatmentId: treatment.rootCanal, teeth: ["36"], planItemId: planned.id }, { treatmentId: treatment.scaling }] });
    expect(await listOpenPlanItems(patientId)).toEqual([]);
    expect(await listToothTreatments(patientId)).toMatchObject([{ name: "Root Canal Treatment", toothNumbers: ["36"], status: "completed", dentistName: "Dr. Test Dentist" }]);
  });

  it("asks for something to save", () => {
    const parse = (finding: object | null) => toothUpdateSchema.safeParse({ tooth: "36", finding, planned: null }).error?.issues.map((i) => [i.path.join("."), i.message]);
    expect(parse(null)).toEqual([["finding.condition", "Change the condition, add a note or plan a treatment"]]);
    expect(parse({ condition: "", surfaces: [], notes: "Sensitive" })).toEqual([["finding.condition", "Select a condition"]]);
  });
});

describe("treatment plans", () => {
  const plan = (patientId: string) =>
    createPlan(
      clinic.dentist,
      patientId,
      planSchema.parse({
        title: "Restore lower left",
        dentistId: clinic.dentist.id,
        items: [
          { treatmentId: treatment.rootCanal, description: "Root canal", teeth: ["36"], estimatedCost: "15000", phase: 1 },
          { treatmentId: treatment.crown, description: "Crown", teeth: ["36"], estimatedCost: "20000.50", phase: 2 },
          { treatmentId: treatment.scaling, description: "Scaling", teeth: [], estimatedCost: "3000", phase: 2 },
        ],
      }),
      clinic.settings,
    );

  it("follows treatment from proposal to completion", async () => {
    const { id: patientId } = await register(clinic);
    const { id } = await plan(patientId);
    await setPlanStatus(clinic.owner, id, "accepted");
    const [rootCanal, crown, scaling] = await listOpenPlanItems(patientId);
    await treat(clinic, patientId, { procedures: [{ treatmentId: treatment.rootCanal, planItemId: rootCanal.id, teeth: ["36"] }] });
    expect(await listPatientPlans(patientId)).toMatchObject([{ status: "in_progress", estimate: "38000.50", progress: { done: 1, total: 3 } }]);
    expect(await refusal(treat(clinic, patientId, { procedures: [{ treatmentId: treatment.rootCanal, planItemId: rootCanal.id, teeth: ["36"] }] }))).toMatch(/no longer open/);
    await setPlanItemCancelled(clinic.dentist, scaling.id, true);
    await treat(clinic, patientId, { procedures: [{ treatmentId: treatment.crown, planItemId: crown.id, teeth: ["36"] }] });
    expect(await listPatientPlans(patientId)).toMatchObject([{ status: "completed", estimate: "35000.50", progress: { done: 2, total: 2 }, completedAt: expect.any(Date) }]);
  });

  it("can be rewritten only while it is a proposal", async () => {
    const { id: patientId } = await register(clinic);
    const { id } = await plan(patientId);
    const shorter = planSchema.parse({ title: "Shorter plan", items: [{ description: "Scaling", teeth: [], estimatedCost: "3000", phase: 1 }] });
    await updatePlan(clinic.dentist, id, shorter, clinic.settings);
    expect(await listPatientPlans(patientId)).toMatchObject([{ title: "Shorter plan", estimate: "3000.00", items: [{ description: "Scaling" }] }]);
    await setPlanStatus(clinic.dentist, id, "accepted");
    expect(await refusal(updatePlan(clinic.dentist, id, shorter, clinic.settings))).toMatch(/Only a proposed plan/);
    await setPlanStatus(clinic.dentist, id, "cancelled");
    expect(await listOpenPlanItems(patientId)).toEqual([]);
    expect(await refusal(setPlanStatus(clinic.dentist, id, "accepted"))).toMatch(/cannot be marked/);
  });
});

describe("prescriptions", () => {
  const write = (patientId: string, details: object = {}) =>
    createPrescription(
      clinic.dentist,
      newPrescriptionSchema.parse({
        patientId,
        dentistId: clinic.dentist.id,
        issuedOn: clinic.today,
        diagnosis: "Pericoronitis",
        advice: "Warm saline rinses",
        items: [
          { medicine: "Medicine B", dosage: "500 mg", frequency: "Three times a day", duration: "5 days", instructions: "After food" },
          { medicine: "Medicine A", dosage: "400 mg" },
        ],
        ...details,
      }),
      clinic.today,
      crypto.randomUUID(),
    );

  it("keeps what the dentist wrote, in the order it was written", async () => {
    const { id: patientId } = await register(clinic);
    const { id, rxNumber } = await write(patientId);
    expect(rxNumber).toMatch(/^RX-\d{6}$/);
    const saved = await getPrescription(id);
    expect(saved).toMatchObject({ rxNumber, diagnosis: "Pericoronitis", advice: "Warm saline rinses", dentist: { fullName: "Dr. Test Dentist" } });
    expect(saved?.items.map((i) => [i.medicine, i.dosage, i.duration])).toEqual([["Medicine B", "500 mg", "5 days"], ["Medicine A", "400 mg", null]]);
  });

  it("is cancelled with a reason, never deleted", async () => {
    const { id: patientId } = await register(clinic);
    const { id } = await write(patientId);
    await cancelPrescription(clinic.dentist, id, "Wrong dose");
    expect(await getPrescription(id)).toMatchObject({ deleteReason: "Wrong dose", deletedAt: expect.any(Date), items: [{ medicine: "Medicine B" }, { medicine: "Medicine A" }] });
    expect(await refusal(cancelPrescription(clinic.dentist, id, "Again"))).toMatch(/already cancelled/);
  });

  it("needs a medicine or advice, a dentist, and no future date", async () => {
    const { id: patientId } = await register(clinic);
    expect(newPrescriptionSchema.safeParse({ patientId, dentistId: clinic.dentist.id, issuedOn: clinic.today, items: [] }).success).toBe(false);
    await write(patientId, { items: [] });
    expect(await refusal(write(patientId, { issuedOn: addDays(clinic.today, 1) }))).toMatch(/future/);
    const { id } = await saveTemplate(clinic.dentist, null, templateSchema.parse({ name: "After extraction", items: [{ medicine: "Medicine A", dosage: "400 mg" }] }));
    expect(await saveTemplate(clinic.dentist, id, templateSchema.parse({ name: "After an extraction", items: [], advice: "Rest" }))).toEqual({ id });
  });
});

describe("follow-ups", () => {
  it("moves from pending to done, and counts what needs attention", async () => {
    const { id: patientId } = await register(clinic);
    const before = await followUpSummary(clinic.today, clinic.settings.timezone);
    const schedule = (dueDate: string) => createFollowUp(clinic.owner, newFollowUpSchema.parse({ patientId, dueDate, reason: "Check healing", priority: "normal" }), clinic.today);
    const [a, b, c] = [await schedule(clinic.today), await schedule(addDays(clinic.today, 3)), await schedule(addDays(clinic.today, 30))];
    expect(await followUpSummary(clinic.today, clinic.settings.timezone)).toMatchObject({ dueToday: before.dueToday + 1, nextWeek: before.nextWeek + 1 });
    // Seen from two days later, the first one is overdue.
    expect(await followUpSummary(addDays(clinic.today, 2), clinic.settings.timezone)).toMatchObject({ overdue: before.overdue + 1 });
    await completeFollowUp(clinic.owner, a.id, "Healing well");
    await cancelFollowUp(clinic.owner, b.id, "Moved away");
    await updateFollowUp(clinic.owner, c.id, followUpEditSchema.parse({ dueDate: addDays(clinic.today, 40), reason: "Check healing", priority: "high" }), clinic.today);
    expect((await listPatientFollowUps(patientId)).map((f) => [f.status, f.priority, f.outcome])).toEqual([["pending", "high", null], ["cancelled", "normal", "Moved away"], ["completed", "normal", "Healing well"]]);
    expect(await refusal(completeFollowUp(clinic.owner, a.id, "Again"))).toMatch(/already completed/);
    expect(await refusal(schedule(addDays(clinic.today, -1)))).toMatch(/today or later/);
  });
});
