import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import { db, type Transaction } from "@/lib/db";
import { documents, patientConsents, staff, treatmentRecords, treatments } from "@/lib/db/schema";
import { UserError } from "@/lib/action-result";
import { formatDate } from "@/lib/dates";
import type { UploadType } from "@/lib/files";
import { CONSENT_TYPES, fileProblem, isPhotoCategory, UPLOAD_CATEGORIES, type DocumentCategory } from "@/lib/documents";
import { consentTypeLabels, documentCategoryLabels } from "@/lib/labels";
import { optionalText, optionalUuid, requiredDate, requiredText } from "@/lib/validation";
import { audit, diff } from "./audit";
import { requireActivePatient } from "./patients";
import { requireOpenRecord, type RecordActor } from "./record-access";

/* ------------------------------------------------------------------ input */

/** Details of an uploaded document. The date is when it was taken or issued, so it cannot be after today. */
export function documentSchema(today: string) {
  return z.object({
    category: z.enum(UPLOAD_CATEGORIES, { error: "Choose what this is" }),
    title: requiredText(120, "Give it a title"),
    takenOn: requiredDate("Enter the date it was taken or issued").refine((d) => d <= today, "The date cannot be in the future"),
    treatmentRecordId: optionalUuid(),
    notes: optionalText(1000),
  });
}

export type DocumentInput = z.infer<ReturnType<typeof documentSchema>>;

export function consentSchema(today: string) {
  return z.object({
    type: z.enum(CONSENT_TYPES, { error: "Choose what the patient consented to" }),
    grantedOn: requiredDate("Enter the date it was signed").refine((d) => d <= today, "The date cannot be in the future"),
    notes: optionalText(500),
  });
}

export type ConsentInput = z.infer<ReturnType<typeof consentSchema>>;

/** A file already saved in storage, with its preview when it is an image. */
export type StoredFile = { key: string; previewKey: string | null; name: string; type: UploadType; size: number };

/* ---------------------------------------------------------------- helpers */

function fileColumns(file: StoredFile) {
  return { storageKey: file.key, thumbnailKey: file.previewKey, fileName: file.name, mimeType: file.type, sizeBytes: file.size };
}

/** The procedure a document is linked to: it must be one of this patient's treatment records. */
async function procedureLabel(tx: Transaction, patientId: string, treatmentRecordId: string | null): Promise<string | null> {
  if (!treatmentRecordId) return null;
  const [record] = await tx
    .select({ name: treatmentRecords.treatmentName, performedOn: treatmentRecords.performedOn })
    .from(treatmentRecords)
    .where(and(eq(treatmentRecords.id, treatmentRecordId), eq(treatmentRecords.patientId, patientId)));
  if (!record) throw new UserError("Choose one of this patient's procedures.", "treatmentRecordId");
  return `${record.name} on ${formatDate(record.performedOn)}`;
}

/** Locks a document for a change and refuses consent forms, which change only through their consent record. */
async function lockEditable(tx: Transaction, actor: RecordActor, id: string) {
  const [row] = await tx
    .select({
      patientId: documents.patientId,
      category: documents.category,
      title: documents.title,
      takenOn: documents.takenOn,
      treatmentRecordId: documents.treatmentRecordId,
      notes: documents.notes,
      approvedForMarketing: documents.approvedForMarketing,
      mimeType: documents.mimeType,
      deletedAt: documents.deletedAt,
    })
    .from(documents)
    .where(eq(documents.id, id))
    .for("update");
  if (!row) throw new UserError("This document no longer exists.");
  await requireOpenRecord(tx, actor, row.patientId);
  if (row.deletedAt) throw new UserError("This document was removed, so it can no longer be changed.");
  if (row.category === "consent") throw new UserError("A signed consent form stays with its consent record. To end the consent, withdraw it under Consents.");
  return row;
}

function label(category: DocumentCategory, title: string): string {
  return `${documentCategoryLabels[category]}: ${title}`;
}

/* ------------------------------------------------------- document writes */

export async function createDocument(actor: RecordActor, patientId: string, input: DocumentInput, file: StoredFile): Promise<{ id: string }> {
  return db.transaction(async (tx) => {
    await requireActivePatient(tx, patientId);
    await requireOpenRecord(tx, actor, patientId);
    const procedure = await procedureLabel(tx, patientId, input.treatmentRecordId);
    const [row] = await tx
      .insert(documents)
      .values({ patientId, ...input, ...fileColumns(file), uploadedById: actor.id })
      .returning({ id: documents.id });
    await audit(tx, actor, {
      action: "document.upload",
      entityType: "document",
      entityId: row.id,
      patientId,
      summary: `Uploaded ${label(input.category, input.title)} (${formatDate(input.takenOn)})${procedure ? `, for ${procedure}` : ""}`,
    });
    return row;
  });
}

/** Edits a document's details. A photo that stops being a treatment photo leaves the gallery. */
export async function updateDocument(actor: RecordActor, id: string, input: DocumentInput): Promise<{ patientId: string }> {
  return db.transaction(async (tx) => {
    const before = await lockEditable(tx, actor, id);
    const problem = fileProblem(input.category, before.mimeType);
    if (problem) throw new UserError(problem);
    await procedureLabel(tx, before.patientId, input.treatmentRecordId);
    const after = { ...input, approvedForMarketing: before.approvedForMarketing && isPhotoCategory(input.category) };
    const changes = diff(before, after);
    if (Object.keys(changes).length === 0) return { patientId: before.patientId };
    await tx.update(documents).set(after).where(eq(documents.id, id));
    await audit(tx, actor, {
      action: "document.update",
      entityType: "document",
      entityId: id,
      patientId: before.patientId,
      summary: `Edited ${label(input.category, input.title)}${before.approvedForMarketing && !after.approvedForMarketing ? ". It is no longer a treatment photo, so it left the gallery" : ""}`,
      changes,
    });
    return { patientId: before.patientId };
  });
}

/** Removal keeps the document and its file: it is marked removed, with the reason, and leaves the gallery. */
export async function removeDocument(actor: RecordActor, id: string, reason: string): Promise<{ patientId: string }> {
  return db.transaction(async (tx) => {
    const before = await lockEditable(tx, actor, id);
    await tx
      .update(documents)
      .set({ deletedAt: new Date(), deletedById: actor.id, deleteReason: reason, approvedForMarketing: false })
      .where(eq(documents.id, id));
    await audit(tx, actor, {
      action: "document.delete",
      entityType: "document",
      entityId: id,
      patientId: before.patientId,
      summary: `Removed ${label(before.category, before.title)}: ${reason}`,
    });
    return { patientId: before.patientId };
  });
}

/**
 * Approves a treatment photo for marketing and public display, or withdraws the approval. Approval
 * needs the patient's signed consent to photo use on file and not withdrawn.
 */
export async function setMarketingApproval(actor: RecordActor, id: string, approved: boolean): Promise<{ patientId: string }> {
  return db.transaction(async (tx) => {
    const before = await lockEditable(tx, actor, id);
    if (!isPhotoCategory(before.category)) throw new UserError("Only before and after photos can be used for marketing.");
    if (before.approvedForMarketing === approved) return { patientId: before.patientId };
    let consentNote = "";
    if (approved) {
      // FOR SHARE: a consent being withdrawn at this moment is either seen as withdrawn here, or its
      // withdrawal waits for this approval and then takes it back.
      const [consent] = await tx
        .select({ grantedOn: patientConsents.grantedOn })
        .from(patientConsents)
        .where(and(eq(patientConsents.patientId, before.patientId), eq(patientConsents.type, "marketing_photos"), isNull(patientConsents.revokedAt)))
        .orderBy(desc(patientConsents.grantedOn))
        .limit(1)
        .for("share");
      if (!consent) throw new UserError("Record the patient's signed consent to photo use (under Consents) before approving photos for marketing.");
      consentNote = ` (consent signed ${formatDate(consent.grantedOn)})`;
    }
    await tx.update(documents).set({ approvedForMarketing: approved }).where(eq(documents.id, id));
    await audit(tx, actor, {
      action: approved ? "document.approve" : "document.unapprove",
      entityType: "document",
      entityId: id,
      patientId: before.patientId,
      summary: approved
        ? `Approved ${label(before.category, before.title)} for marketing and public display${consentNote}`
        : `Withdrew ${label(before.category, before.title)} from marketing and public display`,
    });
    return { patientId: before.patientId };
  });
}

/* -------------------------------------------------------- consent writes */

/** Records a consent with its signed form, which is filed among the patient's documents. */
export async function recordConsent(actor: RecordActor, patientId: string, input: ConsentInput, form: StoredFile): Promise<void> {
  await db.transaction(async (tx) => {
    await requireActivePatient(tx, patientId);
    await requireOpenRecord(tx, actor, patientId);
    const [document] = await tx
      .insert(documents)
      .values({ patientId, category: "consent", title: `Signed consent: ${consentTypeLabels[input.type]}`, takenOn: input.grantedOn, ...fileColumns(form), uploadedById: actor.id })
      .returning({ id: documents.id });
    const [consent] = await tx
      .insert(patientConsents)
      .values({ patientId, type: input.type, grantedOn: input.grantedOn, documentId: document.id, notes: input.notes, recordedById: actor.id })
      .returning({ id: patientConsents.id });
    await audit(tx, actor, {
      action: "consent.record",
      entityType: "consent",
      entityId: consent.id,
      patientId,
      summary: `Recorded consent: ${consentTypeLabels[input.type]}, signed ${formatDate(input.grantedOn)}, with the signed form${input.notes ? ` (${input.notes})` : ""}`,
    });
  });
}

/**
 * Withdraws a consent. When it was the patient's last consent to photo use, every approved photo of the
 * patient leaves the gallery in the same step.
 */
export async function withdrawConsent(actor: RecordActor, id: string, reason: string): Promise<{ patientId: string }> {
  return db.transaction(async (tx) => {
    const [consent] = await tx
      .select({ patientId: patientConsents.patientId, type: patientConsents.type, grantedOn: patientConsents.grantedOn, revokedAt: patientConsents.revokedAt })
      .from(patientConsents)
      .where(eq(patientConsents.id, id))
      .for("update");
    if (!consent) throw new UserError("This consent record no longer exists.");
    await requireOpenRecord(tx, actor, consent.patientId);
    if (consent.revokedAt) throw new UserError("This consent is already withdrawn.");
    await tx.update(patientConsents).set({ revokedAt: new Date(), revokedById: actor.id, revokeReason: reason }).where(eq(patientConsents.id, id));

    let galleryNote = "";
    if (consent.type === "marketing_photos") {
      const [other] = await tx
        .select({ id: patientConsents.id })
        .from(patientConsents)
        .where(and(eq(patientConsents.patientId, consent.patientId), eq(patientConsents.type, "marketing_photos"), isNull(patientConsents.revokedAt)))
        .limit(1);
      if (!other) {
        const removed = await tx
          .update(documents)
          .set({ approvedForMarketing: false })
          .where(and(eq(documents.patientId, consent.patientId), eq(documents.approvedForMarketing, true)))
          .returning({ id: documents.id });
        if (removed.length) galleryNote = `. ${removed.length === 1 ? "1 photo" : `${removed.length} photos`} left the gallery`;
      }
    }
    await audit(tx, actor, {
      action: "consent.withdraw",
      entityType: "consent",
      entityId: id,
      patientId: consent.patientId,
      summary: `Withdrew consent: ${consentTypeLabels[consent.type]} (signed ${formatDate(consent.grantedOn)}): ${reason}${galleryNote}`,
    });
    return { patientId: consent.patientId };
  });
}

/* ------------------------------------------------------------------ reads */

const uploader = alias(staff, "uploader");
const remover = alias(staff, "remover");

/** Every document of the patient, removed ones included (marked), newest first. */
export async function listPatientDocuments(patientId: string) {
  return db
    .select({
      id: documents.id,
      category: documents.category,
      title: documents.title,
      takenOn: documents.takenOn,
      notes: documents.notes,
      fileName: documents.fileName,
      mimeType: documents.mimeType,
      sizeBytes: documents.sizeBytes,
      hasPreview: sql<boolean>`${documents.thumbnailKey} is not null`,
      approvedForMarketing: documents.approvedForMarketing,
      treatmentRecordId: documents.treatmentRecordId,
      procedureName: treatmentRecords.treatmentName,
      procedureDate: treatmentRecords.performedOn,
      procedureTeeth: treatmentRecords.toothNumbers,
      uploadedByName: uploader.fullName,
      createdAt: documents.createdAt,
      deletedAt: documents.deletedAt,
      deletedByName: remover.fullName,
      deleteReason: documents.deleteReason,
    })
    .from(documents)
    .leftJoin(treatmentRecords, eq(treatmentRecords.id, documents.treatmentRecordId))
    .leftJoin(uploader, eq(uploader.id, documents.uploadedById))
    .leftJoin(remover, eq(remover.id, documents.deletedById))
    .where(eq(documents.patientId, patientId))
    .orderBy(desc(documents.takenOn), desc(documents.createdAt));
}

export type PatientDocument = Awaited<ReturnType<typeof listPatientDocuments>>[number];

const recorder = alias(staff, "recorder");
const revoker = alias(staff, "revoker");

/** The patient's consents, current ones first. */
export async function listPatientConsents(patientId: string) {
  return db
    .select({
      id: patientConsents.id,
      type: patientConsents.type,
      grantedOn: patientConsents.grantedOn,
      notes: patientConsents.notes,
      documentId: patientConsents.documentId,
      recordedByName: recorder.fullName,
      revokedAt: patientConsents.revokedAt,
      revokedByName: revoker.fullName,
      revokeReason: patientConsents.revokeReason,
    })
    .from(patientConsents)
    .leftJoin(recorder, eq(recorder.id, patientConsents.recordedById))
    .leftJoin(revoker, eq(revoker.id, patientConsents.revokedById))
    .where(eq(patientConsents.patientId, patientId))
    .orderBy(sql`${patientConsents.revokedAt} is not null`, desc(patientConsents.grantedOn), desc(patientConsents.createdAt));
}

export type PatientConsent = Awaited<ReturnType<typeof listPatientConsents>>[number];

/** The patient's procedures, newest first, for linking a document to one. */
export async function listPatientProcedures(patientId: string) {
  return db
    .select({ id: treatmentRecords.id, name: treatmentRecords.treatmentName, performedOn: treatmentRecords.performedOn, teeth: treatmentRecords.toothNumbers })
    .from(treatmentRecords)
    .where(eq(treatmentRecords.patientId, patientId))
    .orderBy(desc(treatmentRecords.performedOn), desc(treatmentRecords.createdAt));
}

export type PatientProcedure = Awaited<ReturnType<typeof listPatientProcedures>>[number];

/** What the file routes need: where the file is, and what to call it in the access log. */
export async function getDocumentFile(id: string) {
  const [row] = await db
    .select({
      patientId: documents.patientId,
      category: documents.category,
      title: documents.title,
      key: documents.storageKey,
      previewKey: documents.thumbnailKey,
      type: documents.mimeType,
      name: documents.fileName,
      approvedForMarketing: documents.approvedForMarketing,
    })
    .from(documents)
    .where(eq(documents.id, id));
  return row ?? null;
}

/** The access-log wording for a document: "X-ray: OPG". */
export function documentLabel(row: { category: DocumentCategory; title: string }): string {
  return label(row.category, row.title);
}

/* ---------------------------------------------------------------- gallery */

export type GalleryFilters = { treatmentId?: string };

/**
 * Photos approved for marketing (only treatment photos can be: see the documents_marketing_photos_only
 * check), as cases: the before and after photos of one procedure, or a patient's photos not linked to a
 * procedure. No names: the gallery is for showing results.
 */
export async function listGallery(filters: GalleryFilters) {
  const rows = await db
    .select({
      id: documents.id,
      category: documents.category,
      title: documents.title,
      takenOn: documents.takenOn,
      patientId: documents.patientId,
      treatmentRecordId: documents.treatmentRecordId,
      procedureName: treatmentRecords.treatmentName,
      procedureDate: treatmentRecords.performedOn,
      procedureTeeth: treatmentRecords.toothNumbers,
      catalogueName: treatments.name,
    })
    .from(documents)
    .leftJoin(treatmentRecords, eq(treatmentRecords.id, documents.treatmentRecordId))
    .leftJoin(treatments, eq(treatments.id, treatmentRecords.treatmentId))
    .where(and(eq(documents.approvedForMarketing, true), isNull(documents.deletedAt), filters.treatmentId ? eq(treatmentRecords.treatmentId, filters.treatmentId) : undefined))
    .orderBy(desc(sql`coalesce(${treatmentRecords.performedOn}, ${documents.takenOn})`), asc(documents.takenOn), asc(documents.createdAt));

  type Case = {
    key: string;
    patientId: string;
    procedureName: string | null;
    procedureDate: string | null;
    procedureTeeth: string[];
    before: typeof rows;
    after: typeof rows;
  };
  const cases = new Map<string, Case>();
  for (const row of rows) {
    const key = row.treatmentRecordId ?? `patient:${row.patientId}`;
    let entry = cases.get(key);
    if (!entry) {
      entry = { key, patientId: row.patientId, procedureName: row.procedureName, procedureDate: row.procedureDate, procedureTeeth: row.procedureTeeth ?? [], before: [], after: [] };
      cases.set(key, entry);
    }
    (row.category === "photo_before" ? entry.before : entry.after).push(row);
  }
  return [...cases.values()];
}

export type GalleryCase = Awaited<ReturnType<typeof listGallery>>[number];

/** Treatments that have at least one case in the gallery, for its filter. */
export async function listGalleryTreatments() {
  return db
    .selectDistinct({ id: treatments.id, name: treatments.name })
    .from(documents)
    .innerJoin(treatmentRecords, eq(treatmentRecords.id, documents.treatmentRecordId))
    .innerJoin(treatments, eq(treatments.id, treatmentRecords.treatmentId))
    .where(and(eq(documents.approvedForMarketing, true), isNull(documents.deletedAt)))
    .orderBy(treatments.name);
}
