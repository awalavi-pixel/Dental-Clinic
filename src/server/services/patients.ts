import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, not, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db, type DbOrTx, type Transaction } from "@/lib/db";
import {
  appointments,
  communications,
  dentalChartHistory,
  dentalCharts,
  discounts,
  documents,
  followUps,
  invoices,
  labOrders,
  patientConsents,
  patientMedicalHistory,
  patientNotes,
  patients,
  payments,
  prescriptions,
  staff,
  treatmentPlans,
  treatmentRecords,
  visits,
} from "@/lib/db/schema";
import { UserError } from "@/lib/action-result";
import { fieldWords } from "@/lib/audit";
import { addMonths, ageOn, type DateString } from "@/lib/dates";
import {
  checkbox,
  optionalCnic,
  optionalDate,
  optionalEmail,
  optionalPhone,
  optionalText,
  optionalUuid,
  phone,
  requiredDate,
  requiredText,
} from "@/lib/validation";
import { audit, diff, type Actor } from "./audit";
import { isOpenTo, patientsOf, requireOpenRecord, type RecordActor } from "./record-access";
import { activeOrExactCode, bestMatchFirst, patientTextCondition, type PatientSearchContext } from "./search";

/* ------------------------------------------------------------- validation */

export const patientSchema = z
  .object({
    fullName: requiredText(120, "Enter the patient's full name"),
    gender: z.preprocess((v) => (v == null || v === "" ? null : v), z.enum(["male", "female", "other"]).nullable()),
    dateOfBirth: optionalDate(),
    ageYears: z.preprocess((v) => (v === "" || v == null ? null : Number(v)), z.number().int().min(0).max(120).nullable()),
    phone: phone(),
    whatsapp: optionalPhone(),
    email: optionalEmail(),
    cnic: optionalCnic(),
    address: optionalText(300),
    city: optionalText(80),
    guardianName: optionalText(120),
    emergencyContactName: optionalText(120),
    emergencyContactPhone: optionalPhone(),
    emergencyContactRelation: optionalText(60),
    registrationDate: requiredDate(),
    category: z.enum(["regular", "vip", "staff_family", "corporate", "charity"]),
    referredByPatientId: optionalUuid(),
    referredByName: optionalText(120),
    registrationSource: z.enum(["walk_in", "referral", "phone", "whatsapp", "facebook", "instagram", "google", "website", "other"]),
    assignedDentistId: optionalUuid(),
    status: z.enum(["active", "inactive"]).default("active"),
    inactiveReason: optionalText(200),
    internalNotes: optionalText(2000),
  })
  .superRefine((v, ctx) => {
    if (v.dateOfBirth && v.dateOfBirth > v.registrationDate) {
      ctx.addIssue({ code: "custom", path: ["dateOfBirth"], message: "Date of birth cannot be after the registration date" });
    }
  });

export const medicalSchema = z.object({
  conditions: z.array(z.string().trim().min(1).max(60)).max(40).default([]),
  allergies: optionalText(1000),
  currentMedications: optionalText(1000),
  previousDentalProcedures: optionalText(1000),
  bloodGroup: z.preprocess((v) => (v == null || v === "" ? null : v), z.enum(["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]).nullable()),
  medicalAlerts: optionalText(500),
  specialPrecautions: optionalText(1000),
  notes: optionalText(2000),
});

export type PatientInput = z.infer<typeof patientSchema>;
export type MedicalInput = z.infer<typeof medicalSchema>;

export const duplicateOverride = checkbox();

/**
 * An age entered instead of a date of birth means "age today" and is stored as an estimated birth
 * date, so the age keeps advancing. `keepEstimate` is the record's current estimate: re-saving the
 * same age keeps it rather than drifting the date on every edit.
 */
function toRow(input: PatientInput, today: string, keepEstimate?: string | null) {
  const { ageYears, ...rest } = input;
  const estimated = !input.dateOfBirth && ageYears !== null;
  let dateOfBirth = input.dateOfBirth;
  if (estimated) dateOfBirth = keepEstimate && ageOn(keepEstimate, today) === ageYears ? keepEstimate : addMonths(today, -12 * ageYears!);
  return {
    ...rest,
    dateOfBirth,
    dobEstimated: estimated,
    referredByName: input.referredByPatientId ? null : input.referredByName,
    inactiveReason: input.status === "inactive" ? input.inactiveReason : null,
  };
}

/* ------------------------------------------------------------- duplicates */

export type DuplicateCandidate = {
  id: string;
  patientCode: string;
  fullName: string;
  phone: string;
  registrationDate: string;
  reasons: string[];
};

/** Possible duplicates by phone/WhatsApp number, email, CNIC or a closely similar name. */
export async function findDuplicates(probe: {
  fullName?: string | null;
  phone?: string | null;
  whatsapp?: string | null;
  email?: string | null;
  cnic?: string | null;
  excludeId?: string | null;
}): Promise<DuplicateCandidate[]> {
  const key = (v?: string | null) => (v ? v.replace(/\D/g, "").slice(-10) : "");
  const phoneKeys = [key(probe.phone), key(probe.whatsapp)].filter((k) => k.length >= 7);
  const email = probe.email?.trim().toLowerCase() || null;
  const cnic = probe.cnic ? probe.cnic.replace(/\D/g, "") : null;
  const name = probe.fullName?.trim() || null;

  // The same name in another spelling, such as Aisha Siddiqi and Ayesha Siddiqui.
  const sameSound = name ? sql<boolean>`(name_key(${patients.fullName}) = name_key(${name}) and length(name_key(${name})) > 2)` : sql<boolean>`false`;

  const conditions: SQL[] = [];
  if (phoneKeys.length) conditions.push(or(inArray(patients.phoneKey, phoneKeys), inArray(patients.whatsappKey, phoneKeys))!);
  if (email) conditions.push(sql`lower(${patients.email}) = ${email}`);
  if (cnic && cnic.length === 13) conditions.push(sql`regexp_replace(${patients.cnic}, '\\D', '', 'g') = ${cnic}`);
  if (name && name.length >= 4) conditions.push(sql`(similarity(${patients.fullName}, ${name}) >= 0.55 or ${sameSound})`);
  if (conditions.length === 0) return [];

  const rows = await db
    .select({
      id: patients.id,
      patientCode: patients.patientCode,
      fullName: patients.fullName,
      phone: patients.phone,
      phoneKey: patients.phoneKey,
      whatsappKey: patients.whatsappKey,
      email: patients.email,
      cnic: patients.cnic,
      registrationDate: patients.registrationDate,
      nameScore: name ? sql<number>`similarity(${patients.fullName}, ${name})` : sql<number>`0`,
      sameSound,
    })
    .from(patients)
    .where(and(isNull(patients.deletedAt), probe.excludeId ? ne(patients.id, probe.excludeId) : undefined, or(...conditions)))
    .orderBy(desc(sql`similarity(${patients.fullName}, ${name ?? ""})`))
    .limit(6);

  return rows.map((r) => {
    const reasons: string[] = [];
    if (phoneKeys.includes(r.phoneKey) || (r.whatsappKey && phoneKeys.includes(r.whatsappKey))) reasons.push("Same phone number");
    if (email && r.email?.toLowerCase() === email) reasons.push("Same email");
    if (cnic && r.cnic?.replace(/\D/g, "") === cnic) reasons.push("Same CNIC");
    if (r.nameScore >= 0.55 || r.sameSound) reasons.push(r.nameScore >= 0.95 ? "Same name" : "Similar name");
    return { id: r.id, patientCode: r.patientCode, fullName: r.fullName, phone: r.phone, registrationDate: r.registrationDate, reasons };
  });
}

/* ------------------------------------------------------------------ writes */

export async function createPatient(
  actor: Actor,
  input: PatientInput,
  medical: MedicalInput,
  today: string,
): Promise<{ id: string; patientCode: string }> {
  return db.transaction((tx) => insertPatient(tx, actor, input, medical, today));
}

/** Registers a patient inside a caller's transaction (e.g. together with their first appointment). */
export async function insertPatient(
  tx: Transaction,
  actor: Actor,
  input: PatientInput,
  medical: MedicalInput,
  today: string,
): Promise<{ id: string; patientCode: string }> {
  if (input.referredByPatientId) await assertPatientExists(tx, input.referredByPatientId);
  const [created] = await insertPatients(tx, actor, [{ input, medical, today }]);
  return created;
}

/** `today` is the day an age was given on. */
export type NewPatient = { input: PatientInput; medical: MedicalInput; today: DateString };

/** Registers several patients at once, such as a whole list, and returns them in the same order. */
export async function insertPatients(tx: Transaction, actor: Actor, entries: NewPatient[]): Promise<{ id: string; patientCode: string }[]> {
  const rows = entries.map(({ input, medical, today }) => ({ id: randomUUID(), medical, details: toRow(input, today) }));
  const created = await tx
    .insert(patients)
    .values(rows.map(({ id, details }) => ({ id, ...details, createdById: actor.id })))
    .returning({ id: patients.id, fullName: patients.fullName, patientCode: patients.patientCode });
  await tx.insert(patientMedicalHistory).values(rows.map(({ id, medical }) => ({ patientId: id, ...medical, updatedById: actor.id })));
  await audit(
    tx,
    actor,
    ...created.map(({ id, fullName, patientCode }) => ({ action: "patient.create", entityType: "patient" as const, entityId: id, patientId: id, summary: `Registered patient ${fullName} (${patientCode})` })),
  );
  const codes = new Map(created.map(({ id, patientCode }) => [id, patientCode]));
  return rows.map(({ id }) => ({ id, patientCode: codes.get(id)! }));
}

/** Saves a patient's details, and their medical history unless it is null (the form leaves it out for who may not see it). */
export async function updatePatient(actor: RecordActor, id: string, input: PatientInput, medical: MedicalInput | null, today: string): Promise<void> {
  await db.transaction(async (tx) => {
    const [before] = await tx.select().from(patients).where(and(eq(patients.id, id), isNull(patients.deletedAt))).for("update");
    if (!before) throw new UserError("Patient not found.");
    // Asked first: handing the patient to another dentist in the same form can end one's own access.
    if (medical) await requireOpenRecord(tx, actor, id);
    if (input.referredByPatientId === id) throw new UserError("A patient cannot refer themselves.", "referredByPatientId");
    if (input.referredByPatientId) await assertPatientExists(tx, input.referredByPatientId);
    const row = toRow(input, today, before.dobEstimated ? before.dateOfBirth : null);
    await tx.update(patients).set(row).where(eq(patients.id, id));
    const changes = diff(before as unknown as Record<string, unknown>, row as Record<string, unknown>);
    if (Object.keys(changes).length) {
      await audit(tx, actor, {
        action: "patient.update",
        entityType: "patient",
        entityId: id,
        patientId: id,
        summary: `Updated details of ${before.fullName} (${before.patientCode}): ${Object.keys(changes).map(fieldWords).join(", ")}`,
        changes,
      });
    }
    if (medical) await updateMedicalHistory(tx, actor, { id, name: input.fullName }, medical);
  });
}

async function updateMedicalHistory(tx: Transaction, actor: Actor, patient: { id: string; name: string }, input: MedicalInput): Promise<void> {
  const [before] = await tx.select().from(patientMedicalHistory).where(eq(patientMedicalHistory.patientId, patient.id));
  await tx
    .insert(patientMedicalHistory)
    .values({ patientId: patient.id, ...input, updatedById: actor.id })
    .onConflictDoUpdate({ target: patientMedicalHistory.patientId, set: { ...input, updatedById: actor.id, updatedAt: new Date() } });
  const changes = diff((before ?? {}) as Record<string, unknown>, input as Record<string, unknown>);
  if (Object.keys(changes).length === 0) return;
  await audit(tx, actor, {
    action: "patient.medical_update",
    entityType: "medical_history",
    entityId: patient.id,
    patientId: patient.id,
    summary: `Updated medical history of ${patient.name}`,
    changes,
  });
}

export async function archivePatient(actor: Actor, id: string, reason: string): Promise<void> {
  await db.transaction(async (tx) => {
    const [p] = await tx.select().from(patients).where(and(eq(patients.id, id), isNull(patients.deletedAt))).for("update");
    if (!p) throw new UserError("Patient not found.");
    await tx.update(patients).set({ deletedAt: new Date(), deletedById: actor.id, deleteReason: reason }).where(eq(patients.id, id));
    await audit(tx, actor, {
      action: "patient.archive",
      entityType: "patient",
      entityId: id,
      patientId: id,
      summary: `Archived ${p.fullName} (${p.patientCode}): ${reason}`,
    });
  });
}

/** Sets the patient's profile photo, or removes it with null. An earlier photo stays in storage. */
export async function setPatientPhoto(actor: Actor, id: string, photoKey: string | null): Promise<void> {
  await db.transaction(async (tx) => {
    const [p] = await tx
      .select({ photoKey: patients.photoKey })
      .from(patients)
      .where(and(eq(patients.id, id), isNull(patients.deletedAt)))
      .for("update");
    if (!p) throw new UserError("The patient was not found or is archived.");
    if (!photoKey && !p.photoKey) return;
    await tx.update(patients).set({ photoKey }).where(eq(patients.id, id));
    await audit(tx, actor, {
      action: "patient.photo",
      entityType: "patient",
      entityId: id,
      patientId: id,
      summary: photoKey ? (p.photoKey ? "Changed the profile photo" : "Added a profile photo") : "Removed the profile photo",
    });
  });
}

export async function getPatientPhotoKey(id: string): Promise<string | null> {
  const [row] = await db.select({ photoKey: patients.photoKey }).from(patients).where(eq(patients.id, id));
  return row?.photoKey ?? null;
}

export async function restorePatient(actor: Actor, id: string): Promise<void> {
  await db.transaction(async (tx) => {
    const [p] = await tx.select().from(patients).where(and(eq(patients.id, id), isNotNull(patients.deletedAt))).for("update");
    if (!p) throw new UserError("Archived patient not found.");
    if (p.mergedIntoId) throw new UserError("This record was merged into another patient and cannot be restored.");
    await tx.update(patients).set({ deletedAt: null, deletedById: null, deleteReason: null }).where(eq(patients.id, id));
    await audit(tx, actor, { action: "patient.restore", entityType: "patient", entityId: id, patientId: id, summary: `Restored ${p.fullName} (${p.patientCode})` });
  });
}

async function assertPatientExists(tx: Transaction, id: string) {
  const [row] = await tx.select({ id: patients.id }).from(patients).where(and(eq(patients.id, id), isNull(patients.deletedAt)));
  if (!row) throw new UserError("The selected patient no longer exists.");
}

/** For clinical and financial writes: the patient must exist and be neither archived nor merged. */
export async function requireActivePatient(conn: DbOrTx, id: string): Promise<{ name: string; code: string }> {
  const [row] = await conn
    .select({ name: patients.fullName, code: patients.patientCode })
    .from(patients)
    .where(and(eq(patients.id, id), isNull(patients.deletedAt)));
  if (!row) throw new UserError("The patient was not found or is archived.");
  return row;
}

export const inactiveReasonSchema = requiredText(200, "Give the reason");

/** Marks a patient who will not be coming back. They leave the recall list and count as inactive until they book or come in. */
export async function markInactive(actor: Actor, id: string, reason: string): Promise<void> {
  await db.transaction(async (tx) => {
    const patient = await requireActivePatient(tx, id);
    const [marked] = await tx
      .update(patients)
      .set({ status: "inactive", inactiveReason: reason })
      .where(and(eq(patients.id, id), eq(patients.status, "active")))
      .returning({ id: patients.id });
    if (!marked) throw new UserError("This patient is already marked as inactive.");
    await audit(tx, actor, {
      action: "patient.update",
      entityType: "patient",
      entityId: id,
      patientId: id,
      summary: `Marked ${patient.name} (${patient.code}) as inactive: ${reason}`,
      changes: { status: { from: "active", to: "inactive" } },
    });
  });
}

/** A patient marked inactive who books or comes in is active again. */
export async function welcomeBack(tx: Transaction, actor: Actor, id: string): Promise<void> {
  const [back] = await tx
    .update(patients)
    .set({ status: "active", inactiveReason: null })
    .where(and(eq(patients.id, id), eq(patients.status, "inactive")))
    .returning({ name: patients.fullName, code: patients.patientCode });
  if (!back) return;
  await audit(tx, actor, {
    action: "patient.update",
    entityType: "patient",
    entityId: id,
    patientId: id,
    summary: `${back.name} (${back.code}) is an active patient again`,
    changes: { status: { from: "inactive", to: "active" } },
  });
}

/**
 * Moves every record of `duplicateId` onto `primaryId`, then archives the duplicate with a pointer to
 * the primary. Nothing is deleted: invoices, payments, chart history and documents all move intact.
 */
export async function mergePatients(actor: Actor, primaryId: string, duplicateId: string): Promise<void> {
  if (primaryId === duplicateId) throw new UserError("Choose two different patients.");
  await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(patients)
      .where(and(inArray(patients.id, [primaryId, duplicateId]), isNull(patients.deletedAt)))
      .for("update");
    const primary = rows.find((r) => r.id === primaryId);
    const duplicate = rows.find((r) => r.id === duplicateId);
    if (!primary || !duplicate) throw new UserError("Both patients must exist and be active.");

    const move = { patientId: primaryId };
    await tx.update(appointments).set(move).where(eq(appointments.patientId, duplicateId));
    await tx.update(visits).set(move).where(eq(visits.patientId, duplicateId));
    await tx.update(treatmentRecords).set(move).where(eq(treatmentRecords.patientId, duplicateId));
    await tx.update(treatmentPlans).set(move).where(eq(treatmentPlans.patientId, duplicateId));
    await tx.update(invoices).set(move).where(eq(invoices.patientId, duplicateId));
    await tx.update(payments).set(move).where(eq(payments.patientId, duplicateId));
    await tx.update(discounts).set(move).where(eq(discounts.patientId, duplicateId));
    await tx.update(prescriptions).set(move).where(eq(prescriptions.patientId, duplicateId));
    await tx.update(followUps).set(move).where(eq(followUps.patientId, duplicateId));
    await tx.update(labOrders).set(move).where(eq(labOrders.patientId, duplicateId));
    await tx.update(documents).set(move).where(eq(documents.patientId, duplicateId));
    await tx.update(communications).set(move).where(eq(communications.patientId, duplicateId));
    await tx.update(patientNotes).set(move).where(eq(patientNotes.patientId, duplicateId));
    await tx.update(patientConsents).set(move).where(eq(patientConsents.patientId, duplicateId));
    await tx.update(dentalChartHistory).set(move).where(eq(dentalChartHistory.patientId, duplicateId));
    // Current chart: keep the primary's entry where both have one; history above keeps the rest.
    await tx.execute(sql`
      update ${dentalCharts} d set patient_id = ${primaryId}
      where d.patient_id = ${duplicateId}
        and not exists (select 1 from ${dentalCharts} p where p.patient_id = ${primaryId} and p.tooth = d.tooth)`);
    await tx.delete(dentalCharts).where(eq(dentalCharts.patientId, duplicateId));
    await tx.update(patients).set({ referredByPatientId: primaryId }).where(eq(patients.referredByPatientId, duplicateId));

    // Fill gaps in the primary's profile and medical history from the duplicate.
    const fill: Partial<typeof patients.$inferInsert> = {};
    for (const field of ["gender", "dateOfBirth", "whatsapp", "email", "cnic", "address", "city", "guardianName", "emergencyContactName", "emergencyContactPhone", "emergencyContactRelation", "assignedDentistId"] as const) {
      if (primary[field] == null && duplicate[field] != null) (fill as Record<string, unknown>)[field] = duplicate[field];
    }
    if (Object.keys(fill).length) await tx.update(patients).set(fill).where(eq(patients.id, primaryId));
    const histories = await tx.select().from(patientMedicalHistory).where(inArray(patientMedicalHistory.patientId, [primaryId, duplicateId]));
    const hp = histories.find((h) => h.patientId === primaryId);
    const hd = histories.find((h) => h.patientId === duplicateId);
    if (hd) {
      const merged = {
        conditions: [...new Set([...(hp?.conditions ?? []), ...hd.conditions])],
        allergies: joinText(hp?.allergies, hd.allergies),
        currentMedications: joinText(hp?.currentMedications, hd.currentMedications),
        previousDentalProcedures: joinText(hp?.previousDentalProcedures, hd.previousDentalProcedures),
        bloodGroup: hp?.bloodGroup ?? hd.bloodGroup,
        medicalAlerts: joinText(hp?.medicalAlerts, hd.medicalAlerts),
        specialPrecautions: joinText(hp?.specialPrecautions, hd.specialPrecautions),
        notes: joinText(hp?.notes, hd.notes),
        updatedById: actor.id,
      };
      await tx
        .insert(patientMedicalHistory)
        .values({ patientId: primaryId, ...merged })
        .onConflictDoUpdate({ target: patientMedicalHistory.patientId, set: { ...merged, updatedAt: new Date() } });
    }

    await tx
      .update(patients)
      .set({ mergedIntoId: primaryId, deletedAt: new Date(), deletedById: actor.id, deleteReason: `Merged into ${primary.patientCode}` })
      .where(eq(patients.id, duplicateId));
    await audit(tx, actor, {
      action: "patient.merge",
      entityType: "patient",
      entityId: primaryId,
      patientId: primaryId,
      summary: `Merged duplicate ${duplicate.fullName} (${duplicate.patientCode}) into ${primary.fullName} (${primary.patientCode})`,
      changes: { duplicateId, duplicateCode: duplicate.patientCode, filledFields: Object.keys(fill) },
    });
  });
}

function joinText(a?: string | null, b?: string | null): string | null {
  if (!a) return b ?? null;
  if (!b || a.includes(b)) return a;
  return `${a}\n${b}`;
}

/* ------------------------------------------------------------------- notes */

export async function addPatientNote(actor: Actor, patientId: string, body: string, pinned: boolean): Promise<void> {
  await db.transaction(async (tx) => {
    await assertPatientExists(tx, patientId);
    const [note] = await tx.insert(patientNotes).values({ patientId, body, pinned, createdById: actor.id }).returning({ id: patientNotes.id });
    await audit(tx, actor, { action: "patient.note_add", entityType: "patient_note", entityId: note.id, patientId, summary: "Added a note" });
  });
}

export async function removePatientNote(actor: Actor, noteId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const [note] = await tx.select().from(patientNotes).where(and(eq(patientNotes.id, noteId), isNull(patientNotes.deletedAt)));
    if (!note) throw new UserError("Note not found.");
    await tx.update(patientNotes).set({ deletedAt: new Date() }).where(eq(patientNotes.id, noteId));
    await audit(tx, actor, { action: "patient.note_remove", entityType: "patient_note", entityId: noteId, patientId: note.patientId, summary: "Removed a note", changes: { body: note.body } });
  });
}

export async function setNotePinned(noteId: string, pinned: boolean): Promise<string> {
  const [note] = await db.update(patientNotes).set({ pinned }).where(eq(patientNotes.id, noteId)).returning({ patientId: patientNotes.patientId });
  if (!note) throw new UserError("Note not found.");
  return note.patientId;
}

/* ------------------------------------------------------------------- reads */

export type PatientListFilters = {
  q?: string;
  regFrom?: string;
  regTo?: string;
  lastFrom?: string;
  lastTo?: string;
  treatment?: string;
  dentist?: string;
  balance?: "outstanding" | "clear";
  status?: "active" | "inactive" | "archived";
  category?: string;
  sort?: "name" | "registered" | "lastVisit" | "balance";
  dir?: "asc" | "desc";
  page?: number;
};

export const PATIENTS_PAGE_SIZE = 25;

/** The day a patient was last at the clinic: their last visit, or the registration of one who never had a visit. */
export const lastSeenSql = sql<string>`greatest(${patients.registrationDate}, (select max(v.visit_date) from ${visits} v where v.patient_id = ${patients.id}))`;

/** Marked inactive, or not seen since the given date with nothing booked. The date comes from the "inactive after" setting. */
export function inactivePatient(since: string): SQL {
  return sql`(${patients.status} = 'inactive' or ${lastSeenSql} < ${since}
    and not exists (select 1 from ${appointments} a where a.patient_id = ${patients.id} and a.starts_at >= now() and a.status in ('scheduled', 'confirmed')))`;
}

const lastVisitSql = sql<string | null>`(select max(v.visit_date) from ${visits} v where v.patient_id = ${patients.id})`;
const balanceSql = sql<string>`(select coalesce(sum(i.balance), 0) from ${invoices} i where i.patient_id = ${patients.id} and i.status <> 'void')`;
const nextAppointmentSql = sql<Date | null>`(select min(a.starts_at) from ${appointments} a where a.patient_id = ${patients.id} and a.starts_at >= now() and a.status in ('scheduled','confirmed'))`;

export async function listPatients(filters: PatientListFilters, ctx: PatientSearchContext & { inactiveSince: string }) {
  const conditions: (SQL | undefined)[] = [];
  if (filters.status === "archived") conditions.push(isNotNull(patients.deletedAt), isNull(patients.mergedIntoId));
  else {
    conditions.push(activeOrExactCode(filters.q));
    if (filters.status) conditions.push(filters.status === "inactive" ? inactivePatient(ctx.inactiveSince) : not(inactivePatient(ctx.inactiveSince)));
  }
  if (filters.q) conditions.push(patientTextCondition(filters.q, ctx));
  if (filters.regFrom) conditions.push(sql`${patients.registrationDate} >= ${filters.regFrom}`);
  if (filters.regTo) conditions.push(sql`${patients.registrationDate} <= ${filters.regTo}`);
  if (filters.lastFrom) conditions.push(sql`${lastVisitSql} >= ${filters.lastFrom}`);
  if (filters.lastTo) conditions.push(sql`${lastVisitSql} <= ${filters.lastTo}`);
  if (filters.treatment) {
    conditions.push(sql`exists (select 1 from ${treatmentRecords} tr where tr.patient_id = ${patients.id} and tr.treatment_id = ${filters.treatment})`, isOpenTo(ctx, patients.id));
  }
  if (filters.dentist) conditions.push(sql`${patients.id} in (select own.patient_id from ${patientsOf(filters.dentist)} own)`);
  if (filters.balance === "outstanding") conditions.push(sql`${balanceSql} > 0`);
  if (filters.balance === "clear") conditions.push(sql`${balanceSql} = 0`);
  if (filters.category) conditions.push(sql`${patients.category} = ${filters.category}`);

  const where = and(...conditions);
  const dir = filters.dir === "asc" ? asc : desc;
  const orders = {
    name: [filters.dir === "desc" ? desc(patients.fullName) : asc(patients.fullName)],
    registered: [dir(patients.registrationDate), dir(patients.createdAt)],
    lastVisit: [sql`${lastVisitSql} ${sql.raw(filters.dir === "asc" ? "asc" : "desc")} nulls last`],
    balance: [sql`${balanceSql} ${sql.raw(filters.dir === "asc" ? "asc" : "desc")}`],
  };
  const order = filters.q && !filters.sort ? bestMatchFirst(filters.q) : orders[filters.sort ?? "registered"];

  const page = Math.max(1, filters.page ?? 1);
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        id: patients.id,
        patientCode: patients.patientCode,
        fullName: patients.fullName,
        gender: patients.gender,
        dateOfBirth: patients.dateOfBirth,
        phone: patients.phone,
        category: patients.category,
        status: patients.status,
        registrationDate: patients.registrationDate,
        deletedAt: patients.deletedAt,
        dentistName: staff.fullName,
        lastVisit: lastVisitSql,
        balance: balanceSql,
        nextAppointment: nextAppointmentSql,
      })
      .from(patients)
      .leftJoin(staff, eq(staff.id, patients.assignedDentistId))
      .where(where)
      .orderBy(...order, asc(patients.id))
      .limit(PATIENTS_PAGE_SIZE)
      .offset((page - 1) * PATIENTS_PAGE_SIZE),
    db.select({ total: sql<number>`count(*)::int` }).from(patients).where(where),
  ]);
  return {
    rows: rows.map((r) => ({ ...r, age: r.dateOfBirth ? ageOn(r.dateOfBirth, ctx.today) : null, nextAppointment: r.nextAppointment ? new Date(r.nextAppointment) : null })),
    total,
    page,
  };
}

/** The patients registered last, for the dashboard. */
export async function listNewestPatients(limit: number) {
  return db
    .select({
      id: patients.id,
      fullName: patients.fullName,
      patientCode: patients.patientCode,
      phone: patients.phone,
      registrationDate: patients.registrationDate,
      registrationSource: patients.registrationSource,
      photoKey: patients.photoKey,
      updatedAt: patients.updatedAt,
    })
    .from(patients)
    .where(isNull(patients.deletedAt))
    .orderBy(desc(patients.registrationDate), desc(patients.createdAt))
    .limit(limit);
}

export async function getPatient(id: string) {
  const [row] = await db
    .select({ patient: patients, dentistName: staff.fullName })
    .from(patients)
    .leftJoin(staff, eq(staff.id, patients.assignedDentistId))
    .where(eq(patients.id, id));
  if (!row) return null;
  const [medical] = await db.select().from(patientMedicalHistory).where(eq(patientMedicalHistory.patientId, id));
  let referrer: { id: string; fullName: string; patientCode: string; phone: string } | null = null;
  if (row.patient.referredByPatientId) {
    [referrer] = await db
      .select({ id: patients.id, fullName: patients.fullName, patientCode: patients.patientCode, phone: patients.phone })
      .from(patients)
      .where(eq(patients.id, row.patient.referredByPatientId));
  }
  let mergedInto: { id: string; patientCode: string } | null = null;
  if (row.patient.mergedIntoId) {
    [mergedInto] = await db.select({ id: patients.id, patientCode: patients.patientCode }).from(patients).where(eq(patients.id, row.patient.mergedIntoId));
  }
  return { ...row.patient, dentistName: row.dentistName, medical: medical ?? null, referrer, mergedInto };
}

export type PatientRecord = NonNullable<Awaited<ReturnType<typeof getPatient>>>;

export async function getPatientStats(id: string) {
  const [stats] = await db
    .select({
      totalVisits: sql<number>`(select count(*)::int from ${visits} v where v.patient_id = ${id})`,
      lastVisit: sql<string | null>`(select max(v.visit_date) from ${visits} v where v.patient_id = ${id})`,
      treatments: sql<number>`(select count(*)::int from ${treatmentRecords} t where t.patient_id = ${id})`,
      billed: sql<string>`(select coalesce(sum(i.total), 0) from ${invoices} i where i.patient_id = ${id} and i.status <> 'void')`,
      discounts: sql<string>`(select coalesce(sum(i.item_discount_total + i.invoice_discount_amount), 0) from ${invoices} i where i.patient_id = ${id} and i.status <> 'void')`,
      paid: sql<string>`(select coalesce(sum(i.amount_paid), 0) from ${invoices} i where i.patient_id = ${id} and i.status <> 'void')`,
      outstanding: sql<string>`(select coalesce(sum(i.balance), 0) from ${invoices} i where i.patient_id = ${id} and i.status <> 'void')`,
      referrals: sql<number>`(select count(*)::int from ${patients} r where r.referred_by_patient_id = ${id} and r.deleted_at is null)`,
    })
    .from(sql`(select 1) as one`);
  const [next] = await db
    .select({ id: appointments.id, startsAt: appointments.startsAt, status: appointments.status, dentistName: staff.fullName })
    .from(appointments)
    .innerJoin(staff, eq(staff.id, appointments.dentistId))
    .where(and(eq(appointments.patientId, id), sql`${appointments.startsAt} >= now()`, inArray(appointments.status, ["scheduled", "confirmed"])))
    .orderBy(asc(appointments.startsAt))
    .limit(1);
  return { ...stats, nextAppointment: next ?? null };
}

export type PatientStats = Awaited<ReturnType<typeof getPatientStats>>;

/** Compact list for pickers (appointment booking, invoices, referrals…). */
export async function searchPatientsLite(q: string, ctx: PatientSearchContext, limit = 8) {
  const query = q.trim();
  if (query.length < 2) return [];
  return db
    .select({ id: patients.id, patientCode: patients.patientCode, fullName: patients.fullName, phone: patients.phone, dateOfBirth: patients.dateOfBirth })
    .from(patients)
    .where(and(isNull(patients.deletedAt), patientTextCondition(query, ctx)))
    .orderBy(...bestMatchFirst(query))
    .limit(limit);
}

export async function listNotes(patientId: string) {
  return db
    .select({ id: patientNotes.id, body: patientNotes.body, pinned: patientNotes.pinned, createdAt: patientNotes.createdAt, author: staff.fullName })
    .from(patientNotes)
    .leftJoin(staff, eq(staff.id, patientNotes.createdById))
    .where(and(eq(patientNotes.patientId, patientId), isNull(patientNotes.deletedAt)))
    .orderBy(desc(patientNotes.pinned), desc(patientNotes.createdAt));
}

/** "Ayesha Khan (ADC-000012)", archived patients included; null when there is no such patient. */
export async function getPatientLabel(id: string): Promise<string | null> {
  const [row] = await db.select({ name: patients.fullName, code: patients.patientCode }).from(patients).where(eq(patients.id, id));
  return row ? `${row.name} (${row.code})` : null;
}

export async function listDentists() {
  return db
    .select({ id: staff.id, fullName: staff.fullName })
    .from(staff)
    .where(and(isNull(staff.deletedAt), ne(staff.employmentStatus, "inactive"), sql`exists (select 1 from doctors d where d.staff_id = ${staff.id})`))
    .orderBy(staff.fullName);
}

/** What a merge would move: the record's identity and how much history it carries. */
export async function getMergeSummary(id: string) {
  const [row] = await db
    .select({
      id: patients.id,
      patientCode: patients.patientCode,
      fullName: patients.fullName,
      phone: patients.phone,
      email: patients.email,
      cnic: patients.cnic,
      dateOfBirth: patients.dateOfBirth,
      registrationDate: patients.registrationDate,
      deletedAt: patients.deletedAt,
      appointments: db.$count(appointments, eq(appointments.patientId, patients.id)),
      visits: db.$count(visits, eq(visits.patientId, patients.id)),
      treatments: db.$count(treatmentRecords, eq(treatmentRecords.patientId, patients.id)),
      invoices: db.$count(invoices, eq(invoices.patientId, patients.id)),
      payments: db.$count(payments, eq(payments.patientId, patients.id)),
      documents: db.$count(documents, and(eq(documents.patientId, patients.id), isNull(documents.deletedAt))),
    })
    .from(patients)
    .where(eq(patients.id, id));
  return row ?? null;
}

export type MergeSummary = NonNullable<Awaited<ReturnType<typeof getMergeSummary>>>;

/** Minimal identity of an active patient, for pre-filling pickers. */
export async function getPatientBrief(id: string) {
  const [row] = await db
    .select({ id: patients.id, fullName: patients.fullName, patientCode: patients.patientCode, phone: patients.phone, assignedDentistId: patients.assignedDentistId })
    .from(patients)
    .where(and(eq(patients.id, id), isNull(patients.deletedAt)));
  return row ?? null;
}
