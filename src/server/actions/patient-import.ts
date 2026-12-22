"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { handleActionError, success, UserError, validationFailure, type ActionResult } from "@/lib/action-result";
import { today } from "@/lib/dates";
import { formatFileSize } from "@/lib/files";
import { MAX_IMPORT_BYTES } from "@/lib/patient-import";
import { formToObject } from "@/lib/validation";
import { actorFor, getSettings, requirePermission } from "../auth";
import { displayName } from "../files";
import { checkPatientList, importPatientList, importSchema, type ListCheck } from "../services/patient-import";

async function readFile(entry: FormDataEntryValue | null) {
  if (!(entry instanceof File) || entry.size === 0) throw new UserError("Choose the file with the list.", "file");
  if (entry.size > MAX_IMPORT_BYTES) throw new UserError(`This file is ${formatFileSize(entry.size)}. A list can be up to ${formatFileSize(MAX_IMPORT_BYTES)}, so remove pictures or divide it into several files.`, "file");
  return { bytes: new Uint8Array(await entry.arrayBuffer()), name: displayName(entry.name) };
}

/** Says what an import of the chosen list would do. Nothing is saved. */
export async function checkPatientImport(formData: FormData): Promise<ActionResult<ListCheck>> {
  try {
    await requirePermission("settings.manage", "patients.create");
    const now = today((await getSettings()).timezone);
    const options = importSchema(now).safeParse(formToObject(formData));
    if (!options.success) return validationFailure(options.error);
    const file = await readFile(formData.get("file"));
    return success(undefined, await checkPatientList(file.bytes, options.data, now));
  } catch (error) {
    return handleActionError(error);
  }
}

/** Registers the patients of a list. It is read and checked again, because the browser cannot be trusted with the answer. */
export async function importPatients(formData: FormData, submissionId: string): Promise<ActionResult<{ imported: number }>> {
  try {
    const user = await requirePermission("settings.manage", "patients.create");
    const now = today((await getSettings()).timezone);
    const options = importSchema(now).safeParse(formToObject(formData));
    if (!options.success) return validationFailure(options.error);
    const file = await readFile(formData.get("file"));
    const imported = await importPatientList(await actorFor(user), file.bytes, file.name, options.data, now, z.uuid().parse(submissionId));
    revalidatePath("/", "layout");
    return success(undefined, { imported });
  } catch (error) {
    return handleActionError(error);
  }
}
