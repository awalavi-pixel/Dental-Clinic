"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { failure, handleActionError, success, UserError, validationFailure, type ActionResult } from "@/lib/action-result";
import { today } from "@/lib/dates";
import { fileProblem } from "@/lib/documents";
import { isImage } from "@/lib/files";
import { formToObject, requiredText } from "@/lib/validation";
import { actorFor, getSettings, requirePermission } from "../auth";
import { readUpload, storeFile, type Upload } from "../files";
import { documentPreview } from "../images";
import {
  consentSchema,
  createDocument,
  documentSchema,
  recordConsent,
  removeDocument,
  setMarketingApproval,
  updateDocument,
  withdrawConsent,
  type StoredFile,
} from "../services/documents";

/** Saves an upload and, for an image, its preview. The preview is made first: it also proves the image can be read. */
async function store(upload: Upload): Promise<StoredFile> {
  const preview = isImage(upload.type) ? await documentPreview(upload.bytes) : null;
  const key = await storeFile("documents", upload.bytes, upload.type);
  const previewKey = preview ? await storeFile("previews", preview, "image/webp") : null;
  return { key, previewKey, name: upload.name, type: upload.type, size: upload.size };
}

type Checked<T> = { ok: true; input: T; file: StoredFile } | { ok: false; result: ActionResult };

/**
 * Validates the details and the file (in `field`, required) together, so every problem shows at once;
 * `fits` checks the file against the details. Then stores the file.
 */
async function checkUpload<T>(
  schema: z.ZodType<T>,
  formData: FormData,
  field: string,
  missing: string,
  fits: (input: T, upload: Upload) => string | null,
): Promise<Checked<T>> {
  const parsed = schema.safeParse(formToObject(formData));
  const file = await readUpload(formData.get(field));
  const upload = file.ok ? file.upload : null;
  if (!parsed.success || !upload) {
    const result = parsed.success ? failure("Please correct the highlighted fields.") : validationFailure(parsed.error);
    if (!upload) result.fieldErrors = { ...result.fieldErrors, [field]: [file.ok ? missing : file.error] };
    return { ok: false, result };
  }
  const misfit = fits(parsed.data, upload);
  if (misfit) return { ok: false, result: failure(misfit, { [field]: [misfit] }) };
  try {
    return { ok: true, input: parsed.data, file: await store(upload) };
  } catch (error) {
    if (error instanceof UserError) return { ok: false, result: failure(error.message, { [field]: [error.message] }) };
    throw error;
  }
}

function reasonOf(reason: string, message: string): { ok: true; reason: string } | { ok: false; result: ActionResult } {
  const parsed = requiredText(300, message).safeParse(reason);
  return parsed.success ? { ok: true, reason: parsed.data } : { ok: false, result: failure(parsed.error.issues[0].message) };
}

export async function uploadDocumentAction(patientId: string, formData: FormData): Promise<ActionResult> {
  try {
    const user = await requirePermission("documents.upload");
    const id = z.uuid().parse(patientId);
    const settings = await getSettings();
    const checked = await checkUpload(documentSchema(today(settings.timezone)), formData, "file", "Choose the file to upload", (input, upload) => fileProblem(input.category, upload.type));
    if (!checked.ok) return checked.result;
    await createDocument(await actorFor(user), id, checked.input, checked.file);
  } catch (error) {
    return handleActionError(error);
  }
  revalidatePath("/", "layout");
  return success("Document uploaded.");
}

export async function updateDocumentAction(id: string, formData: FormData): Promise<ActionResult> {
  try {
    const user = await requirePermission("documents.upload");
    const settings = await getSettings();
    const parsed = documentSchema(today(settings.timezone)).safeParse(formToObject(formData));
    if (!parsed.success) return validationFailure(parsed.error);
    await updateDocument(await actorFor(user), z.uuid().parse(id), parsed.data);
  } catch (error) {
    return handleActionError(error);
  }
  revalidatePath("/", "layout");
  return success("Document updated.");
}

export async function removeDocumentAction(id: string, reason: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("documents.upload");
    const checked = reasonOf(reason, "Give a reason for removing it");
    if (!checked.ok) return checked.result;
    await removeDocument(await actorFor(user), z.uuid().parse(id), checked.reason);
  } catch (error) {
    return handleActionError(error);
  }
  revalidatePath("/", "layout");
  return success("Document removed. It stays in the patient file, marked removed.");
}

export async function setMarketingApprovalAction(id: string, approved: boolean): Promise<ActionResult> {
  try {
    const user = await requirePermission("documents.upload");
    await setMarketingApproval(await actorFor(user), z.uuid().parse(id), z.boolean().parse(approved));
  } catch (error) {
    return handleActionError(error);
  }
  revalidatePath("/", "layout");
  return success(approved ? "Photo approved for the before & after gallery." : "Photo taken out of the gallery.");
}

export async function recordConsentAction(patientId: string, formData: FormData): Promise<ActionResult> {
  try {
    const user = await requirePermission("documents.upload");
    const id = z.uuid().parse(patientId);
    const settings = await getSettings();
    const checked = await checkUpload(consentSchema(today(settings.timezone)), formData, "form", "Attach the signed consent form", () => null);
    if (!checked.ok) return checked.result;
    await recordConsent(await actorFor(user), id, checked.input, checked.file);
  } catch (error) {
    return handleActionError(error);
  }
  revalidatePath("/", "layout");
  return success("Consent recorded with the signed form.");
}

export async function withdrawConsentAction(id: string, reason: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("documents.upload");
    const checked = reasonOf(reason, "Say why or how the consent was withdrawn");
    if (!checked.ok) return checked.result;
    await withdrawConsent(await actorFor(user), z.uuid().parse(id), checked.reason);
  } catch (error) {
    return handleActionError(error);
  }
  revalidatePath("/", "layout");
  return success("Consent withdrawn.");
}
