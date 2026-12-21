"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { failure, handleActionError, success, validationFailure, type ActionResult } from "@/lib/action-result";
import { today } from "@/lib/dates";
import { actorFor, getSettings, requirePermission } from "../auth";
import {
  cancelFollowUp,
  completeFollowUp,
  createFollowUp,
  followUpEditSchema,
  followUpNoteSchema,
  newFollowUpSchema,
  updateFollowUp,
  type FollowUpEditFormInput,
  type NewFollowUpFormInput,
} from "../services/followups";

export async function createFollowUpAction(input: NewFollowUpFormInput): Promise<ActionResult> {
  try {
    const user = await requirePermission("followups.manage");
    const parsed = newFollowUpSchema.safeParse(input);
    if (!parsed.success) return validationFailure(parsed.error);
    const settings = await getSettings();
    await createFollowUp(await actorFor(user), parsed.data, today(settings.timezone));
    revalidatePath("/", "layout");
    return success("Follow-up scheduled.");
  } catch (error) {
    return handleActionError(error);
  }
}

export async function updateFollowUpAction(id: string, input: FollowUpEditFormInput): Promise<ActionResult> {
  try {
    const user = await requirePermission("followups.manage");
    const parsed = followUpEditSchema.safeParse(input);
    if (!parsed.success) return validationFailure(parsed.error);
    const settings = await getSettings();
    await updateFollowUp(await actorFor(user), z.uuid().parse(id), parsed.data, today(settings.timezone));
    revalidatePath("/", "layout");
    return success("Follow-up updated.");
  } catch (error) {
    return handleActionError(error);
  }
}

function parseNote(note: string) {
  const parsed = followUpNoteSchema.safeParse(note);
  return parsed.success ? { note: parsed.data } : { error: failure(parsed.error.issues[0].message, { reason: [parsed.error.issues[0].message] }) };
}

export async function completeFollowUpAction(id: string, outcome: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("followups.manage");
    const checked = parseNote(outcome);
    if (checked.error) return checked.error;
    await completeFollowUp(await actorFor(user), z.uuid().parse(id), checked.note);
    revalidatePath("/", "layout");
    return success("Follow-up completed.");
  } catch (error) {
    return handleActionError(error);
  }
}

export async function cancelFollowUpAction(id: string, reason: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("followups.manage");
    const checked = parseNote(reason);
    if (checked.error) return checked.error;
    await cancelFollowUp(await actorFor(user), z.uuid().parse(id), checked.note);
    revalidatePath("/", "layout");
    return success("Follow-up cancelled.");
  } catch (error) {
    return handleActionError(error);
  }
}
