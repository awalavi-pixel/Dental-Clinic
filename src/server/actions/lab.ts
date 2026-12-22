"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { failure, handleActionError, success, validationFailure, type ActionResult } from "@/lib/action-result";
import { today } from "@/lib/dates";
import { actorFor, getSettings, requirePermission } from "../auth";
import {
  cancelLabOrder,
  createLabOrder,
  fitLabOrder,
  labCancelReasonSchema,
  labOrderEditSchema,
  newLabOrderSchema,
  receiveLabOrder,
  sendBackLabOrder,
  sendBackSchema,
  updateLabOrder,
  type LabOrderEditFormInput,
  type NewLabOrderFormInput,
  type SendBackInput,
} from "../services/lab";

export async function createLabOrderAction(input: NewLabOrderFormInput, submissionId: string): Promise<ActionResult> {
  let destination: string;
  try {
    const user = await requirePermission("lab.manage");
    const parsed = newLabOrderSchema.safeParse(input);
    if (!parsed.success) return validationFailure(parsed.error);
    const { id } = await createLabOrder(await actorFor(user), parsed.data, today((await getSettings()).timezone), z.uuid().parse(submissionId));
    destination = `/lab/${id}?created=1`;
  } catch (error) {
    return handleActionError(error);
  }
  revalidatePath("/", "layout");
  redirect(destination);
}

export async function updateLabOrderAction(id: string, input: LabOrderEditFormInput): Promise<ActionResult> {
  try {
    const user = await requirePermission("lab.manage");
    const parsed = labOrderEditSchema.safeParse(input);
    if (!parsed.success) return validationFailure(parsed.error);
    await updateLabOrder(await actorFor(user), z.uuid().parse(id), parsed.data, today((await getSettings()).timezone));
  } catch (error) {
    return handleActionError(error);
  }
  revalidatePath("/", "layout");
  redirect(`/lab/${id}`);
}

export async function receiveLabOrderAction(id: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("lab.manage");
    await receiveLabOrder(await actorFor(user), z.uuid().parse(id), today((await getSettings()).timezone));
    revalidatePath("/", "layout");
    return success("Back from the laboratory, ready to fit.");
  } catch (error) {
    return handleActionError(error);
  }
}

export async function fitLabOrderAction(id: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("lab.manage");
    await fitLabOrder(await actorFor(user), z.uuid().parse(id), today((await getSettings()).timezone));
    revalidatePath("/", "layout");
    return success("Marked as fitted today.");
  } catch (error) {
    return handleActionError(error);
  }
}

export async function sendBackLabOrderAction(id: string, input: SendBackInput): Promise<ActionResult> {
  try {
    const user = await requirePermission("lab.manage");
    const parsed = sendBackSchema.safeParse(input);
    if (!parsed.success) return validationFailure(parsed.error);
    await sendBackLabOrder(await actorFor(user), z.uuid().parse(id), parsed.data, today((await getSettings()).timezone));
    revalidatePath("/", "layout");
    return success("Sent back. The correction is on the new slip.");
  } catch (error) {
    return handleActionError(error);
  }
}

export async function cancelLabOrderAction(id: string, reason: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("lab.manage");
    const parsed = labCancelReasonSchema.safeParse(reason);
    if (!parsed.success) return failure(parsed.error.issues[0].message, { reason: [parsed.error.issues[0].message] });
    await cancelLabOrder(await actorFor(user), z.uuid().parse(id), parsed.data);
    revalidatePath("/", "layout");
    return success("Lab order cancelled. It stays on file with the reason.");
  } catch (error) {
    return handleActionError(error);
  }
}
