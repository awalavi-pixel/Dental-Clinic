import { and, asc, desc, eq, gte, ilike, inArray, lte, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import { db, type Transaction } from "@/lib/db";
import { doctors, patientMedicalHistory, patients, prescriptionItems, prescriptions, prescriptionTemplates, staff, visits, type PrescriptionTemplateItem } from "@/lib/db/schema";
import { UserError } from "@/lib/action-result";
import { optionalText, optionalUuid, requiredDate, requiredText, uuid } from "@/lib/validation";
import { escapeLike } from "@/lib/search-query";
import { audit, type Actor } from "./audit";
import { hasWords, identifiesPatient } from "./matching";
import { requireActivePatient } from "./patients";
import { isOpenTo, requireOpenRecord, type RecordActor, type RecordReader } from "./record-access";
import { requireDentist } from "./staff";
import { claimSubmission } from "./submissions";

/* -------------------------------------------------------------- validation */

const medicineSchema = z.object({
  medicine: requiredText(200, "Enter the medicine"),
  dosage: optionalText(100),
  frequency: optionalText(100),
  duration: optionalText(100),
  instructions: optionalText(300),
});

const contentShape = {
  diagnosis: optionalText(1000),
  advice: optionalText(2000),
  items: z.array(medicineSchema).max(30, "At most 30 medicines"),
};

function refineContent(v: { items: unknown[]; advice: string | null }, ctx: z.core.$RefinementCtx<{ items: unknown[]; advice: string | null }>) {
  if (!v.items.length && !v.advice) ctx.addIssue({ code: "custom", path: ["items"], message: "Add a medicine or written advice" });
}

export const newPrescriptionSchema = z
  .object({
    patientId: uuid("Select the patient"),
    visitId: optionalUuid(),
    dentistId: uuid("Select the dentist"),
    issuedOn: requiredDate(),
    notes: optionalText(1000),
    ...contentShape,
  })
  .superRefine(refineContent);
export type NewPrescriptionInput = z.infer<typeof newPrescriptionSchema>;
export type NewPrescriptionFormInput = z.input<typeof newPrescriptionSchema>;

export const templateSchema = z.object({ name: requiredText(100, "Name the template"), ...contentShape }).superRefine(refineContent);
export type TemplateInput = z.infer<typeof templateSchema>;
export type TemplateFormInput = z.input<typeof templateSchema>;

export const cancelReasonSchema = requiredText(300, "Give the reason");

/* ------------------------------------------------------------------ writes */

function medicineList(items: { medicine: string }[]): string {
  return items.length ? items.map((i) => i.medicine).join(", ") : "advice only";
}

export async function createPrescription(actor: RecordActor, input: NewPrescriptionInput, today: string, submissionId: string): Promise<{ id: string; rxNumber: string }> {
  if (input.issuedOn > today) throw new UserError("The prescription date cannot be in the future.", "issuedOn");
  return db.transaction(async (tx) => {
    await claimSubmission(tx, submissionId);
    const patient = await requireActivePatient(tx, input.patientId);
    await requireOpenRecord(tx, actor, input.patientId);
    await requireDentist(tx, input.dentistId);
    if (input.visitId) await requirePatientVisit(tx, input.visitId, input.patientId);
    const [row] = await tx
      .insert(prescriptions)
      .values({
        patientId: input.patientId,
        visitId: input.visitId,
        dentistId: input.dentistId,
        issuedOn: input.issuedOn,
        diagnosis: input.diagnosis,
        advice: input.advice,
        notes: input.notes,
        createdById: actor.id,
      })
      .returning({ id: prescriptions.id, rxNumber: prescriptions.rxNumber });
    if (input.items.length) {
      await tx.insert(prescriptionItems).values(input.items.map((item, sortOrder) => ({ ...item, prescriptionId: row.id, sortOrder })));
    }
    await audit(tx, actor, {
      action: "prescription.create",
      entityType: "prescription",
      entityId: row.id,
      patientId: input.patientId,
      summary: `Issued prescription ${row.rxNumber} to ${patient.name} (${patient.code}): ${medicineList(input.items)}`,
    });
    return row;
  });
}

async function requirePatientVisit(tx: Transaction, visitId: string, patientId: string) {
  const [visit] = await tx.select({ patientId: visits.patientId }).from(visits).where(eq(visits.id, visitId));
  if (!visit || visit.patientId !== patientId) throw new UserError("The visit does not belong to this patient.");
}

/** Prescriptions are never edited once issued: a wrong one is cancelled (kept on file) and a new one written. */
export async function cancelPrescription(actor: RecordActor, id: string, reason: string): Promise<void> {
  await db.transaction(async (tx) => {
    const [row] = await tx
      .select({ rxNumber: prescriptions.rxNumber, patientId: prescriptions.patientId, deletedAt: prescriptions.deletedAt })
      .from(prescriptions)
      .where(eq(prescriptions.id, id))
      .for("update");
    if (!row) throw new UserError("Prescription not found.");
    await requireOpenRecord(tx, actor, row.patientId);
    if (row.deletedAt) throw new UserError("This prescription is already cancelled.");
    await tx.update(prescriptions).set({ deletedAt: new Date(), deletedById: actor.id, deleteReason: reason }).where(eq(prescriptions.id, id));
    await audit(tx, actor, {
      action: "prescription.cancel",
      entityType: "prescription",
      entityId: id,
      patientId: row.patientId,
      summary: `Cancelled prescription ${row.rxNumber}: ${reason}`,
    });
  });
}

function templateItems(input: TemplateInput): PrescriptionTemplateItem[] {
  return input.items.map((i) => ({ medicine: i.medicine, dosage: i.dosage ?? "", frequency: i.frequency ?? "", duration: i.duration ?? "", instructions: i.instructions ?? "" }));
}

export async function saveTemplate(actor: Actor, id: string | null, input: TemplateInput): Promise<{ id: string }> {
  return db.transaction(async (tx) => {
    const values = { name: input.name, diagnosis: input.diagnosis, advice: input.advice, items: templateItems(input) };
    let templateId = id;
    if (templateId) {
      const updated = await tx.update(prescriptionTemplates).set(values).where(eq(prescriptionTemplates.id, templateId)).returning({ id: prescriptionTemplates.id });
      if (!updated.length) throw new UserError("Template not found.");
    } else {
      [{ id: templateId }] = await tx.insert(prescriptionTemplates).values({ ...values, createdById: actor.id }).returning({ id: prescriptionTemplates.id });
    }
    await audit(tx, actor, {
      action: id ? "prescription_template.update" : "prescription_template.create",
      entityType: "prescription_template",
      entityId: templateId,
      summary: `${id ? "Updated" : "Created"} the prescription template "${input.name}"`,
    });
    return { id: templateId };
  });
}

export async function deleteTemplate(actor: Actor, id: string): Promise<void> {
  await db.transaction(async (tx) => {
    const [row] = await tx.delete(prescriptionTemplates).where(eq(prescriptionTemplates.id, id)).returning({ name: prescriptionTemplates.name });
    if (!row) throw new UserError("Template not found.");
    await audit(tx, actor, { action: "prescription_template.delete", entityType: "prescription_template", entityId: id, summary: `Deleted the prescription template "${row.name}"` });
  });
}

/* ------------------------------------------------------------------- reads */

const dentist = alias(staff, "dentist");
const creator = alias(staff, "creator");
const canceller = alias(staff, "canceller");

const medicinesAgg = sql<string | null>`(select string_agg(${prescriptionItems.medicine}, ', ' order by ${prescriptionItems.sortOrder}) from ${prescriptionItems} where ${prescriptionItems.prescriptionId} = ${prescriptions.id})`;

export type PrescriptionFilters = { q?: string; dentistId?: string; from?: string; to?: string; page: number };
export const PRESCRIPTIONS_PAGE_SIZE = 50;

/** The prescriptions of the patients whose records the reader may open. */
export async function listPrescriptions(filters: PrescriptionFilters, reader: RecordReader) {
  const conditions: (SQL | undefined)[] = [isOpenTo(reader, prescriptions.patientId)];
  if (filters.q) {
    conditions.push(
      or(
        identifiesPatient(filters.q),
        ilike(prescriptions.rxNumber, `%${escapeLike(filters.q)}%`),
        inArray(prescriptions.id, db.select({ id: prescriptionItems.prescriptionId }).from(prescriptionItems).where(hasWords(prescriptionItems.medicine, filters.q))),
      )!,
    );
  }
  if (filters.dentistId) conditions.push(eq(prescriptions.dentistId, filters.dentistId));
  if (filters.from) conditions.push(gte(prescriptions.issuedOn, filters.from));
  if (filters.to) conditions.push(lte(prescriptions.issuedOn, filters.to));
  const where = and(...conditions);

  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        id: prescriptions.id,
        rxNumber: prescriptions.rxNumber,
        issuedOn: prescriptions.issuedOn,
        patientId: prescriptions.patientId,
        patientName: patients.fullName,
        patientCode: patients.patientCode,
        dentistName: dentist.fullName,
        diagnosis: prescriptions.diagnosis,
        medicines: medicinesAgg,
        cancelled: sql<boolean>`${prescriptions.deletedAt} is not null`,
      })
      .from(prescriptions)
      .innerJoin(patients, eq(patients.id, prescriptions.patientId))
      .innerJoin(dentist, eq(dentist.id, prescriptions.dentistId))
      .where(where)
      .orderBy(desc(prescriptions.issuedOn), desc(prescriptions.createdAt))
      .limit(PRESCRIPTIONS_PAGE_SIZE)
      .offset((filters.page - 1) * PRESCRIPTIONS_PAGE_SIZE),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(prescriptions)
      .innerJoin(patients, eq(patients.id, prescriptions.patientId))
      .where(where),
  ]);
  return { rows, total };
}

export async function listPatientPrescriptions(patientId: string) {
  return db
    .select({
      id: prescriptions.id,
      rxNumber: prescriptions.rxNumber,
      issuedOn: prescriptions.issuedOn,
      dentistName: dentist.fullName,
      diagnosis: prescriptions.diagnosis,
      medicines: medicinesAgg,
      cancelled: sql<boolean>`${prescriptions.deletedAt} is not null`,
    })
    .from(prescriptions)
    .innerJoin(dentist, eq(dentist.id, prescriptions.dentistId))
    .where(eq(prescriptions.patientId, patientId))
    .orderBy(desc(prescriptions.issuedOn), desc(prescriptions.createdAt));
}

export async function getPrescription(id: string) {
  const [row] = await db
    .select({
      id: prescriptions.id,
      rxNumber: prescriptions.rxNumber,
      issuedOn: prescriptions.issuedOn,
      diagnosis: prescriptions.diagnosis,
      advice: prescriptions.advice,
      notes: prescriptions.notes,
      visitId: prescriptions.visitId,
      visitDate: visits.visitDate,
      createdAt: prescriptions.createdAt,
      createdByName: creator.fullName,
      deletedAt: prescriptions.deletedAt,
      deleteReason: prescriptions.deleteReason,
      deletedByName: canceller.fullName,
      dentist: {
        id: dentist.id,
        fullName: dentist.fullName,
        qualification: doctors.qualification,
        specialization: doctors.specialization,
        registrationNumber: doctors.registrationNumber,
      },
      patient: {
        id: patients.id,
        fullName: patients.fullName,
        patientCode: patients.patientCode,
        phone: patients.phone,
        dateOfBirth: patients.dateOfBirth,
        gender: patients.gender,
        archived: sql<boolean>`${patients.deletedAt} is not null`,
        allergies: patientMedicalHistory.allergies,
        medicalAlerts: patientMedicalHistory.medicalAlerts,
      },
    })
    .from(prescriptions)
    .innerJoin(patients, eq(patients.id, prescriptions.patientId))
    .leftJoin(patientMedicalHistory, eq(patientMedicalHistory.patientId, prescriptions.patientId))
    .innerJoin(dentist, eq(dentist.id, prescriptions.dentistId))
    .leftJoin(doctors, eq(doctors.staffId, prescriptions.dentistId))
    .leftJoin(visits, eq(visits.id, prescriptions.visitId))
    .leftJoin(creator, eq(creator.id, prescriptions.createdById))
    .leftJoin(canceller, eq(canceller.id, prescriptions.deletedById))
    .where(eq(prescriptions.id, id));
  if (!row) return null;
  const items = await db
    .select({
      id: prescriptionItems.id,
      medicine: prescriptionItems.medicine,
      dosage: prescriptionItems.dosage,
      frequency: prescriptionItems.frequency,
      duration: prescriptionItems.duration,
      instructions: prescriptionItems.instructions,
    })
    .from(prescriptionItems)
    .where(eq(prescriptionItems.prescriptionId, id))
    .orderBy(asc(prescriptionItems.sortOrder));
  return { ...row, items };
}

export type PrescriptionDetail = NonNullable<Awaited<ReturnType<typeof getPrescription>>>;

export async function listTemplates() {
  return db
    .select({ id: prescriptionTemplates.id, name: prescriptionTemplates.name, diagnosis: prescriptionTemplates.diagnosis, advice: prescriptionTemplates.advice, items: prescriptionTemplates.items, updatedAt: prescriptionTemplates.updatedAt })
    .from(prescriptionTemplates)
    .orderBy(asc(prescriptionTemplates.name));
}

export type PrescriptionTemplate = Awaited<ReturnType<typeof listTemplates>>[number];

export async function getTemplate(id: string): Promise<PrescriptionTemplate | null> {
  const [row] = await db
    .select({ id: prescriptionTemplates.id, name: prescriptionTemplates.name, diagnosis: prescriptionTemplates.diagnosis, advice: prescriptionTemplates.advice, items: prescriptionTemplates.items, updatedAt: prescriptionTemplates.updatedAt })
    .from(prescriptionTemplates)
    .where(eq(prescriptionTemplates.id, id));
  return row ?? null;
}

/** Medicines this clinic has prescribed before, most used first, for typing suggestions. */
export async function listPrescribedMedicines(limit = 300): Promise<string[]> {
  const rows = await db
    .select({ medicine: prescriptionItems.medicine })
    .from(prescriptionItems)
    .groupBy(prescriptionItems.medicine)
    .orderBy(desc(sql`count(*)`), asc(prescriptionItems.medicine))
    .limit(limit);
  return rows.map((r) => r.medicine);
}

/** A patient's visits, newest first, for linking a prescription to one. */
export async function listPatientVisitOptions(patientId: string) {
  return db
    .select({ id: visits.id, visitDate: visits.visitDate })
    .from(visits)
    .where(eq(visits.patientId, patientId))
    .orderBy(desc(visits.visitDate))
    .limit(20);
}
