"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { failure, handleActionError, success, UserError, validationFailure, type ActionResult } from "@/lib/action-result";
import { formArray, formToObject, requiredText } from "@/lib/validation";
import { today } from "@/lib/dates";
import { isImage } from "@/lib/files";
import { actorFor, getSettings, requirePermission, requireUser } from "../auth";
import { readUpload, storeFile } from "../files";
import { profilePhoto } from "../images";
import {
  addPatientNote,
  archivePatient,
  createPatient,
  duplicateOverride,
  findDuplicates,
  getMergeSummary,
  medicalSchema,
  mergePatients,
  patientSchema,
  removePatientNote,
  restorePatient,
  searchPatientsLite,
  setNotePinned,
  setPatientPhoto,
  updateMedicalHistory,
  updatePatient,
  type DuplicateCandidate,
} from "../services/patients";

function parsePatientForm(formData: FormData) {
  const raw = formToObject(formData);
  const patient = patientSchema.safeParse(raw);
  const medical = medicalSchema.safeParse({ ...raw, conditions: formArray(formData, "conditions") });
  return { raw, patient, medical };
}

export async function registerPatient(formData: FormData): Promise<ActionResult<{ duplicates: DuplicateCandidate[] }>> {
  let createdId: string;
  try {
    const user = await requirePermission("patients.create");
    const { raw, patient, medical } = parsePatientForm(formData);
    if (!patient.success) return validationFailure(patient.error);
    if (!medical.success) return validationFailure(medical.error);
    if (!duplicateOverride.parse(raw.confirmDuplicate)) {
      const duplicates = await findDuplicates(patient.data);
      if (duplicates.length) {
        return {
          ok: false,
          error: "This may be a patient who is already registered. Review the matches below, or confirm to register anyway.",
          data: { duplicates },
        };
      }
    }
    const settings = await getSettings();
    const created = await createPatient(await actorFor(user), patient.data, medical.data, today(settings.timezone));
    createdId = created.id;
  } catch (error) {
    return handleActionError(error);
  }
  revalidatePath("/", "layout");
  redirect(`/patients/${createdId}?registered=1`);
}

export async function savePatient(patientId: string, formData: FormData): Promise<ActionResult> {
  try {
    const user = await requirePermission("patients.edit");
    const { patient, medical } = parsePatientForm(formData);
    if (!patient.success) return validationFailure(patient.error);
    const actor = await actorFor(user);
    const settings = await getSettings();
    await updatePatient(actor, patientId, patient.data, today(settings.timezone));
    if (formData.has("medicalSection")) {
      await requirePermission("medical.view");
      if (!medical.success) return validationFailure(medical.error);
      await updateMedicalHistory(actor, patientId, medical.data);
    }
  } catch (error) {
    return handleActionError(error);
  }
  revalidatePath(`/patients/${patientId}`);
  redirect(`/patients/${patientId}`);
}

export async function saveMedicalHistory(patientId: string, formData: FormData): Promise<ActionResult> {
  try {
    const user = await requirePermission("medical.view", "patients.edit");
    const medical = medicalSchema.safeParse({ ...formToObject(formData), conditions: formArray(formData, "conditions") });
    if (!medical.success) return validationFailure(medical.error);
    await updateMedicalHistory(await actorFor(user), patientId, medical.data);
  } catch (error) {
    return handleActionError(error);
  }
  revalidatePath(`/patients/${patientId}`);
  return success("Medical history updated.");
}

export async function checkDuplicates(probe: { fullName?: string; phone?: string; whatsapp?: string; email?: string; cnic?: string; excludeId?: string }) {
  await requirePermission("patients.view");
  return findDuplicates({
    fullName: probe.fullName?.slice(0, 120),
    phone: probe.phone?.slice(0, 30),
    whatsapp: probe.whatsapp?.slice(0, 30),
    email: probe.email?.slice(0, 200),
    cnic: probe.cnic?.slice(0, 20),
    excludeId: probe.excludeId && z.uuid().safeParse(probe.excludeId).success ? probe.excludeId : null,
  });
}

export async function archivePatientAction(patientId: string, formData: FormData): Promise<ActionResult> {
  try {
    const user = await requirePermission("patients.delete");
    const reason = requiredText(300, "Give a reason for archiving").safeParse(formData.get("reason"));
    if (!reason.success) return failure(reason.error.issues[0].message, { reason: [reason.error.issues[0].message] });
    await archivePatient(await actorFor(user), patientId, reason.data);
  } catch (error) {
    return handleActionError(error);
  }
  revalidatePath("/", "layout");
  redirect("/patients?status=archived");
}

export async function restorePatientAction(patientId: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("patients.delete");
    await restorePatient(await actorFor(user), patientId);
  } catch (error) {
    return handleActionError(error);
  }
  revalidatePath("/", "layout");
  return success("Patient restored.");
}

export async function mergePatientsAction(primaryId: string, duplicateId: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("patients.merge");
    if (!z.uuid().safeParse(primaryId).success || !z.uuid().safeParse(duplicateId).success) return failure("Select both patients.");
    await mergePatients(await actorFor(user), primaryId, duplicateId);
  } catch (error) {
    return handleActionError(error);
  }
  revalidatePath("/", "layout");
  redirect(`/patients/${primaryId}?merged=1`);
}

export async function addNote(patientId: string, formData: FormData): Promise<ActionResult> {
  try {
    const user = await requirePermission("patients.view");
    const body = requiredText(4000, "Write a note").safeParse(formData.get("body"));
    if (!body.success) return failure(body.error.issues[0].message, { body: [body.error.issues[0].message] });
    await addPatientNote(await actorFor(user), patientId, body.data, formData.get("pinned") === "on");
  } catch (error) {
    return handleActionError(error);
  }
  revalidatePath(`/patients/${patientId}`);
  return success("Note added.");
}

export async function removeNote(noteId: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("patients.edit");
    await removePatientNote(await actorFor(user), noteId);
  } catch (error) {
    return handleActionError(error);
  }
  revalidatePath("/patients", "layout");
  return success("Note removed.");
}

export async function toggleNotePin(noteId: string, pinned: boolean): Promise<ActionResult> {
  try {
    await requirePermission("patients.view");
    const patientId = await setNotePinned(noteId, pinned);
    revalidatePath(`/patients/${patientId}`);
  } catch (error) {
    return handleActionError(error);
  }
  return success();
}

export async function findPatients(q: string) {
  await requireUser();
  await requirePermission("patients.view");
  const settings = await getSettings();
  return searchPatientsLite(String(q).slice(0, 100), { today: today(settings.timezone), timeZone: settings.timezone });
}

export async function mergeSummary(id: string) {
  await requirePermission("patients.merge");
  if (!z.uuid().safeParse(id).success) return null;
  return getMergeSummary(id);
}

export async function savePatientPhotoAction(patientId: string, formData: FormData): Promise<ActionResult> {
  try {
    const user = await requirePermission("patients.edit");
    const id = z.uuid().parse(patientId);
    const photoError = (message: string) => failure(message, { photo: [message] });
    const file = await readUpload(formData.get("photo"));
    if (!file.ok) return photoError(file.error);
    if (!file.upload) return photoError("Choose a photo");
    if (!isImage(file.upload.type)) return photoError("Choose a JPEG, PNG or WebP image.");
    let photo: Uint8Array;
    try {
      photo = await profilePhoto(file.upload.bytes);
    } catch (error) {
      if (error instanceof UserError) return photoError(error.message);
      throw error;
    }
    await setPatientPhoto(await actorFor(user), id, await storeFile("patient-photos", photo, "image/webp"));
  } catch (error) {
    return handleActionError(error);
  }
  revalidatePath("/", "layout");
  return success("Profile photo saved.");
}

export async function removePatientPhotoAction(patientId: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("patients.edit");
    await setPatientPhoto(await actorFor(user), z.uuid().parse(patientId), null);
  } catch (error) {
    return handleActionError(error);
  }
  revalidatePath("/", "layout");
  return success("Profile photo removed.");
}
