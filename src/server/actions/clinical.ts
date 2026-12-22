"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { handleActionError, success, validationFailure, type ActionResult } from "@/lib/action-result";
import { money } from "@/lib/money";
import { formToObject } from "@/lib/validation";
import { actorFor, getSettings, requirePermission } from "../auth";
import { completeTreatmentRecord, recordSchema, recordTreatment } from "../services/clinical";
import { toothUpdateSchema, updateTooth } from "../services/dental-chart";
import { createPlan, planSchema, PLAN_STATUSES, setPlanItemCancelled, setPlanStatus, updatePlan } from "../services/treatment-plans";
import { createTreatment, deleteTreatment, treatmentSchema, updateTreatment } from "../services/treatments";

export async function recordTreatmentAction(input: z.input<typeof recordSchema>, submissionId: string): Promise<ActionResult> {
  let destination: string;
  try {
    const user = await requirePermission("clinical.write");
    const parsed = recordSchema.safeParse(input);
    if (!parsed.success) return validationFailure(parsed.error);
    const data = parsed.data;
    if (data.billing) await requirePermission("billing.create");
    if (data.fittedLabOrders.length) await requirePermission("lab.manage");
    if (data.billing?.amountReceived && money(data.billing.amountReceived).greaterThan(0)) await requirePermission("payments.record");
    const { visitId } = await recordTreatment(await actorFor(user), data, await getSettings(), z.uuid().parse(submissionId));
    destination = `/patients/${data.patientId}?tab=visits&recorded=${visitId}`;
  } catch (error) {
    return handleActionError(error);
  }
  revalidatePath("/", "layout");
  redirect(destination);
}

export async function completeTreatmentRecordAction(recordId: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("clinical.write");
    await completeTreatmentRecord(await actorFor(user), z.uuid().parse(recordId));
    revalidatePath("/", "layout");
    return success("Treatment marked as completed.");
  } catch (error) {
    return handleActionError(error);
  }
}

export async function updateToothAction(patientId: string, input: z.input<typeof toothUpdateSchema>): Promise<ActionResult> {
  try {
    const user = await requirePermission("clinical.write");
    const parsed = toothUpdateSchema.safeParse(input);
    if (!parsed.success) return validationFailure(parsed.error);
    await updateTooth(await actorFor(user), z.uuid().parse(patientId), parsed.data, await getSettings());
    revalidatePath(`/patients/${patientId}`);
    return success(parsed.data.planned ? "Saved, and added to the treatment plan." : "Dental chart updated.");
  } catch (error) {
    return handleActionError(error);
  }
}

export async function savePlanAction(target: { patientId: string } | { planId: string }, input: z.input<typeof planSchema>): Promise<ActionResult> {
  try {
    const user = await requirePermission("clinical.write");
    const parsed = planSchema.safeParse(input);
    if (!parsed.success) return validationFailure(parsed.error);
    const actor = await actorFor(user);
    const settings = await getSettings();
    if ("planId" in target) await updatePlan(actor, z.uuid().parse(target.planId), parsed.data, settings);
    else await createPlan(actor, z.uuid().parse(target.patientId), parsed.data, settings);
    revalidatePath("/", "layout");
    return success("planId" in target ? "Treatment plan updated." : "Treatment plan created.");
  } catch (error) {
    return handleActionError(error);
  }
}

export async function setPlanStatusAction(planId: string, status: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("clinical.write");
    const next = z.enum(PLAN_STATUSES).parse(status);
    await setPlanStatus(await actorFor(user), z.uuid().parse(planId), next);
    revalidatePath("/", "layout");
    return success(next === "accepted" ? "Plan marked as accepted by the patient." : next === "completed" ? "Plan completed." : "Plan cancelled.");
  } catch (error) {
    return handleActionError(error);
  }
}

export async function setPlanItemCancelledAction(itemId: string, cancelled: boolean): Promise<ActionResult> {
  try {
    const user = await requirePermission("clinical.write");
    await setPlanItemCancelled(await actorFor(user), z.uuid().parse(itemId), cancelled);
    revalidatePath("/", "layout");
    return success(cancelled ? "Procedure cancelled." : "Procedure restored.");
  } catch (error) {
    return handleActionError(error);
  }
}

/** Creates (id null) or updates a treatment catalogue entry. */
export async function saveTreatmentAction(id: string | null, formData: FormData): Promise<ActionResult> {
  try {
    const user = await requirePermission("settings.manage");
    const parsed = treatmentSchema.safeParse(formToObject(formData));
    if (!parsed.success) return validationFailure(parsed.error);
    const actor = await actorFor(user);
    if (id) await updateTreatment(actor, z.uuid().parse(id), parsed.data);
    else await createTreatment(actor, parsed.data);
    revalidatePath("/", "layout");
    return success(id ? "Treatment updated." : "Treatment added to the catalogue.");
  } catch (error) {
    return handleActionError(error);
  }
}

export async function deleteTreatmentAction(id: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("settings.manage");
    await deleteTreatment(await actorFor(user), z.uuid().parse(id));
    revalidatePath("/", "layout");
    return success("Treatment deleted.");
  } catch (error) {
    return handleActionError(error);
  }
}
