import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { addDays } from "@/lib/dates";
import { listAuditLog, listPatientTimeline, listRecentActivity } from "@/server/services/audit";
import { changeAppointmentStatus } from "@/server/services/appointments";
import { completeTreatmentRecord, listPatientVisits, listTreatmentRecords, recordSchema, recordTreatment } from "@/server/services/clinical";
import { listChartChanges, toothUpdateSchema, updateTooth } from "@/server/services/dental-chart";
import { consentSchema, createDocument, documentSchema, listPatientConsents, recordConsent, removeDocument, setMarketingApproval, updateDocument, withdrawConsent } from "@/server/services/documents";
import { getPatient, listPatients, medicalSchema, patientSchema, searchPatientsLite, updatePatient } from "@/server/services/patients";
import { cancelPrescription, createPrescription, listPrescriptions, newPrescriptionSchema } from "@/server/services/prescriptions";
import { mayOpenRecord, RECORD_CLOSED, type RecordReader } from "@/server/services/record-access";
import { searchEverything } from "@/server/services/search";
import { listPendingTasks } from "@/server/services/tasks";
import { createPlan, listPatientPlans, planSchema, setPlanItemCancelled, setPlanStatus, updatePlan } from "@/server/services/treatment-plans";
import { book, hire, openClinic, readerIn, refusal, register, treat, treatmentId, value, type Clinic, type Person } from "../support/clinic";

let clinic: Clinic;
let colleague: Person;
let extraction: string;

beforeAll(async () => {
  clinic = await openClinic();
  colleague = await hire(clinic.owner, "dentist", { fullName: "Dr. Colleague" });
  extraction = await treatmentId("Tooth Extraction");
});

const nobody = { assignedDentistId: "" };
const prescribe = (dentist: Person, actor: Person, patientId: string) =>
  createPrescription(actor, newPrescriptionSchema.parse({ patientId, dentistId: dentist.id, issuedOn: clinic.today, items: [{ medicine: "Medicine Z" }] }), clinic.today, crypto.randomUUID());
const file = { key: "documents/test.pdf", previewKey: null, name: "test.pdf", type: "application/pdf", size: 10 } as const;
const photo = { key: "documents/test.jpg", previewKey: "previews/test.webp", name: "test.jpg", type: "image/jpeg", size: 10 } as const;

describe("whose patient someone is", () => {
  const opens = (reader: RecordReader, id: string) => mayOpenRecord(db, reader, id);

  it("is their dentist's, and nobody else's", async () => {
    const { id } = await register(clinic, { assignedDentistId: colleague.id });
    expect(await opens(colleague, id)).toBe(true);
    expect(await opens(clinic.dentist, id)).toBe(false);
  });

  it("becomes that of the dentist they are booked with, for as long as the appointment stands", async () => {
    const { id } = await register(clinic, nobody);
    const appointment = await book(clinic, id, { dentistId: colleague.id });
    expect(await opens(colleague, id)).toBe(true);
    expect(await opens(clinic.dentist, id)).toBe(false);
    await changeAppointmentStatus(clinic.owner, appointment, "cancelled", clinic.settings, "Not needed");
    expect(await opens(colleague, id)).toBe(false);
  });

  it("stays that of whoever treated them or prescribed for them", async () => {
    const treated = await register(clinic, nobody);
    await recordTreatment(clinic.owner, recordSchema.parse({ patientId: treated.id, dentistId: colleague.id, performedOn: clinic.today, billing: null, followUp: null, completeVisit: true, procedures: [{ treatmentId: extraction, teeth: ["18"], surfaces: [], status: "completed", quantity: 1, unitPrice: "0" }] }), clinic.settings, crypto.randomUUID());
    const prescribed = await register(clinic, nobody);
    await prescribe(colleague, clinic.owner, prescribed.id);
    expect([await opens(colleague, treated.id), await opens(colleague, prescribed.id)]).toEqual([true, true]);
    expect([await opens(clinic.dentist, treated.id), await opens(clinic.dentist, prescribed.id)]).toEqual([false, false]);
  });

  it("does not matter to the owner, the front desk, or a dentist the owner lets open every record", async () => {
    const { id } = await register(clinic, nobody);
    for (const role of ["owner", "receptionist", "accountant", "manager"] as const) expect(await opens(await readerIn(clinic, role), id)).toBe(true);
    expect(await opens({ id: clinic.dentist.id, permissions: [...clinic.dentist.permissions, "records.all"] }, id)).toBe(true);
  });
});

describe("the record of a colleague's patient", () => {
  it("cannot be changed in any way", async () => {
    const { id: patientId } = await register(clinic, { fullName: "Not Mine", assignedDentistId: colleague.id });
    await treat({ ...clinic, dentist: colleague }, patientId, { procedures: [{ treatmentId: extraction, teeth: ["48"], status: "in_progress" }] });
    const [{ records }] = await listPatientVisits(patientId);
    const plan = planSchema.parse({ title: "Plan", items: [{ description: "Scaling", teeth: [], estimatedCost: "3000", phase: 1 }] });
    const { id: planId } = await createPlan(colleague, patientId, plan, clinic.settings);
    const [{ items }] = await listPatientPlans(patientId);
    const { id: prescriptionId } = await prescribe(colleague, colleague, patientId);
    const details = (category = "photo_after") => documentSchema(clinic.today).parse({ category, title: "After", takenOn: clinic.today });
    const consent = consentSchema(clinic.today).parse({ type: "marketing_photos", grantedOn: clinic.today });
    const { id: documentId } = await createDocument(colleague, patientId, details(), photo);
    await recordConsent(colleague, patientId, consent, file);
    const [{ id: consentId }] = await listPatientConsents(patientId);
    const entries = () => value(sql`select count(*) from audit_logs where patient_id = ${patientId}`);
    const before = await entries();

    const me = clinic.dentist;
    const attempts: Record<string, () => Promise<unknown>> = {
      treatment: () => treat(clinic, patientId, { procedures: [{ treatmentId: extraction, teeth: ["18"] }] }),
      completion: () => completeTreatmentRecord(me, records[0].id),
      chart: () => updateTooth(me, patientId, toothUpdateSchema.parse({ tooth: "36", finding: { condition: "decayed", surfaces: [], notes: "" }, planned: null }), clinic.settings),
      newPlan: () => createPlan(me, patientId, plan, clinic.settings),
      plan: () => updatePlan(me, planId, plan, clinic.settings),
      planStatus: () => setPlanStatus(me, planId, "accepted"),
      planItem: () => setPlanItemCancelled(me, items[0].id, true),
      prescription: () => prescribe(me, me, patientId),
      cancelledPrescription: () => cancelPrescription(me, prescriptionId, "Test"),
      upload: () => createDocument(me, patientId, details("xray"), photo),
      document: () => updateDocument(me, documentId, details()),
      removedDocument: () => removeDocument(me, documentId, "Test"),
      gallery: () => setMarketingApproval(me, documentId, true),
      consent: () => recordConsent(me, patientId, consent, file),
      withdrawnConsent: () => withdrawConsent(me, consentId, "Test"),
    };
    for (const [what, attempt] of Object.entries(attempts)) expect([what, await refusal(attempt())]).toEqual([what, RECORD_CLOSED]);
    expect(await entries()).toBe(before);
    expect(await mayOpenRecord(db, me, patientId)).toBe(false);
  });

  it("keeps their medical history as it is, together with the details from the same form", async () => {
    const { id } = await register(clinic, { fullName: "Whole Form", phone: "0300-5550001", assignedDentistId: colleague.id }, { conditions: ["Asthma"] });
    const form = patientSchema.parse({ ...(await getPatient(id)), phone: "0300-5550002" });
    const history = medicalSchema.parse({ conditions: [] });
    expect(await refusal(updatePatient(clinic.dentist, id, form, history, clinic.today))).toBe(RECORD_CLOSED);
    expect(await getPatient(id)).toMatchObject({ phone: "0300-5550001", medical: { conditions: ["Asthma"] } });
    // Without the medical history the form saves: contact details are everyone's work.
    await updatePatient(clinic.dentist, id, form, null, clinic.today);
    expect(await getPatient(id)).toMatchObject({ phone: "0300-5550002", medical: { conditions: ["Asthma"] } });
  });

  it("can be handed over with a last change to the medical history", async () => {
    const { id } = await register(clinic, { fullName: "Handed Over" });
    const form = patientSchema.parse({ ...(await getPatient(id)), assignedDentistId: colleague.id });
    await updatePatient(clinic.dentist, id, form, medicalSchema.parse({ allergies: "Latex" }), clinic.today);
    expect(await getPatient(id)).toMatchObject({ assignedDentistId: colleague.id, medical: { allergies: "Latex" } });
    expect(await mayOpenRecord(db, clinic.dentist, id)).toBe(false);
  });
});

describe("lists, search and the audit log", () => {
  let mine: string;
  let theirs: string;
  const page = { limit: 200, offset: 0 };

  beforeAll(async () => {
    const work = async (dentist: Person, fullName: string) => {
      const { id } = await register(clinic, { fullName, assignedDentistId: dentist.id }, { conditions: ["Epilepsy"] });
      await treat({ ...clinic, dentist }, id, { performedOn: addDays(clinic.today, -3), procedures: [{ treatmentId: await treatmentId("Veneers"), teeth: ["11"], unitPrice: "9000" }] });
      await updateTooth(dentist, id, toothUpdateSchema.parse({ tooth: "21", finding: { condition: "fractured", surfaces: [], notes: "" }, planned: null }), clinic.settings);
      await prescribe(dentist, dentist, id);
      return id;
    };
    mine = await work(clinic.dentist, "Zubair Mine");
    theirs = await work(colleague, "Zubair Theirs");
  });

  it("list the treatments, chart entries and prescriptions of one's own patients", async () => {
    const of = async (reader: RecordReader) => ({
      treatments: (await listTreatmentRecords({ awaitingInvoice: false, page: 1, q: "Zubair" }, reader)).rows.map((r) => r.patientId),
      chart: [...new Set((await listChartChanges({ page: 1, q: "Zubair" }, reader, clinic.settings.timezone)).rows.map((r) => r.patientId))],
      prescriptions: (await listPrescriptions({ page: 1, q: "Zubair" }, reader)).rows.map((r) => r.patientId),
    });
    expect(await of(clinic.dentist)).toEqual({ treatments: [mine], chart: [mine], prescriptions: [mine] });
    expect(await of(colleague)).toEqual({ treatments: [theirs], chart: [theirs], prescriptions: [theirs] });
    const all = [mine, theirs].sort();
    const everyone = await of(clinic.owner);
    expect(Object.values(everyone).map((ids) => ids.sort())).toEqual([all, all, all]);
  });

  it("do not tell who had a treatment that is not one's business", async () => {
    const context = async (reader: RecordReader) => ({ id: reader.id, permissions: reader.permissions, today: clinic.today, timeZone: clinic.settings.timezone, currency: "PKR", inactiveSince: "2020-01-01" });
    const names = async (reader: RecordReader, q: string) => (await searchPatientsLite(q, await context(reader))).map((p) => p.fullName).sort();
    expect(await names(clinic.dentist, "Veneers")).toEqual(["Zubair Mine"]);
    expect(await names(clinic.owner, "Veneers")).toEqual(["Zubair Mine", "Zubair Theirs"]);
    // Everyone on the staff can find a patient by name, to book or bill them.
    expect(await names(clinic.dentist, "Zubair")).toEqual(["Zubair Mine", "Zubair Theirs"]);

    const veneers = await treatmentId("Veneers");
    const filtered = async (reader: RecordReader) => (await listPatients({ treatment: veneers }, await context(reader))).rows.map((r) => r.fullName).sort();
    expect(await filtered(clinic.dentist)).toEqual(["Zubair Mine"]);
    expect(await filtered(clinic.owner)).toEqual(["Zubair Mine", "Zubair Theirs"]);

    const clinical = async (reader: RecordReader) => (await searchEverything("Zubair", await context(reader))).filter((r) => r.group === "Treatments" || r.group === "Prescriptions").map((r) => `${r.title} ${r.subtitle}`);
    expect((await clinical(clinic.owner)).join()).toMatch(/Zubair Theirs/);
    expect(await clinical(clinic.dentist)).toHaveLength(2);
    expect((await clinical(clinic.dentist)).join()).not.toMatch(/Theirs/);
  });

  it("keep the clinical entries about a colleague's patient to that colleague", async () => {
    const kinds = async (reader: RecordReader) => [...new Set((await listPatientTimeline(theirs, reader, 100)).map((e) => e.entityType))].sort();
    // That someone was here is known to all; what was done is not.
    expect(await kinds(clinic.dentist)).toEqual(["patient", "visit"]);
    expect(await kinds(colleague)).toEqual(["dental_chart", "patient", "prescription", "treatment_record", "visit"]);
    const recent = async (reader: RecordReader) => (await listRecentActivity(reader, 200)).filter((e) => e.patientId === theirs).map((e) => e.entityType).sort();
    expect(await recent(clinic.dentist)).toEqual(["patient", "visit"]);
    expect(await recent(colleague)).toContain("prescription");

    // The audit log lists that something was done, without what it says.
    const log = async (reader: RecordReader, q?: string) => listAuditLog({ patientId: theirs, q }, reader, clinic.settings.timezone, page);
    const entry = async (reader: RecordReader) => (await log(reader)).rows.find((r) => r.entityType === "treatment_record");
    expect(await entry(clinic.dentist)).toMatchObject({ summary: null, changes: null, staffName: "Dr. Colleague" });
    expect(await entry(colleague)).toMatchObject({ summary: expect.stringContaining("Veneers") });
    expect([(await log(clinic.dentist, "Veneers")).total, (await log(colleague, "Veneers")).total]).toEqual([0, 1]);
  });

  it("count the treatments to invoice among one's own patients", async () => {
    const waiting = async (reader: RecordReader) => (await listPendingTasks(reader, clinic.settings, clinic.today)).find((t) => t.key === "toInvoice")?.count;
    expect([await waiting(clinic.dentist), await waiting(colleague), await waiting(clinic.owner)]).toEqual([1, 1, 2]);
  });
});
