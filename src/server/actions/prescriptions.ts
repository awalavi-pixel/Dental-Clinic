"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { failure, handleActionError, success, validationFailure, type ActionResult } from "@/lib/action-result";
import { today } from "@/lib/dates";
import { actorFor, getSettings, requirePermission } from "../auth";
import {
  cancelPrescription,
  cancelReasonSchema,
  createPrescription,
  deleteTemplate,
  newPrescriptionSchema,
  saveTemplate,
  templateSchema,
  type NewPrescriptionFormInput,
  type TemplateFormInput,
} from "../services/prescriptions";

export async function createPrescriptionAction(input: NewPrescriptionFormInput, submissionId: string): Promise<ActionResult> {
  let destination: string;
  try {
    const user = await requirePermission("prescriptions.write");
    const parsed = newPrescriptionSchema.safeParse(input);
    if (!parsed.success) return validationFailure(parsed.error);
    const settings = await getSettings();
    const { id } = await createPrescription(await actorFor(user), parsed.data, today(settings.timezone), z.uuid().parse(submissionId));
    destination = `/prescriptions/${id}?created=1`;
  } catch (error) {
    return handleActionError(error);
  }
  revalidatePath("/", "layout");
  redirect(destination);
}

export async function cancelPrescriptionAction(id: string, reason: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("prescriptions.write");
    const parsed = cancelReasonSchema.safeParse(reason);
    if (!parsed.success) return failure(parsed.error.issues[0].message, { reason: [parsed.error.issues[0].message] });
    await cancelPrescription(await actorFor(user), z.uuid().parse(id), parsed.data);
    revalidatePath("/", "layout");
    return success("Prescription cancelled. It stays on file, marked cancelled.");
  } catch (error) {
    return handleActionError(error);
  }
}

/** Creates (id null) or updates a template; returns to the template list. */
export async function saveTemplateAction(id: string | null, input: TemplateFormInput): Promise<ActionResult> {
  try {
    const user = await requirePermission("prescriptions.write");
    const parsed = templateSchema.safeParse(input);
    if (!parsed.success) return validationFailure(parsed.error);
    await saveTemplate(await actorFor(user), id === null ? null : z.uuid().parse(id), parsed.data);
  } catch (error) {
    return handleActionError(error);
  }
  revalidatePath("/", "layout");
  redirect("/prescriptions?tab=templates");
}

/** Saves an issued prescription's medicines and advice as a new template, staying on the page. */
export async function saveAsTemplateAction(input: TemplateFormInput): Promise<ActionResult> {
  try {
    const user = await requirePermission("prescriptions.write");
    const parsed = templateSchema.safeParse(input);
    if (!parsed.success) return validationFailure(parsed.error);
    await saveTemplate(await actorFor(user), null, parsed.data);
    revalidatePath("/", "layout");
    return success(`Saved as the template "${parsed.data.name}".`);
  } catch (error) {
    return handleActionError(error);
  }
}

export async function deleteTemplateAction(id: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("prescriptions.write");
    await deleteTemplate(await actorFor(user), z.uuid().parse(id));
    revalidatePath("/", "layout");
    return success("Template deleted.");
  } catch (error) {
    return handleActionError(error);
  }
}
