"use server";
import { revalidatePath } from "next/cache";
import { failure, handleActionError, success, validationFailure, type ActionResult } from "@/lib/action-result";
import { today } from "@/lib/dates";
import { formToObject, requiredDate, requiredText } from "@/lib/validation";
import { actorFor, getSettings, requirePermission } from "../auth";
import { closeDay, closingSchema, describeDifference, reopenDay } from "../services/closing";

export async function closeDayAction(day: string, formData: FormData): Promise<ActionResult> {
  let message: string;
  try {
    const user = await requirePermission("closing.manage");
    const settings = await getSettings();
    const date = requiredDate().refine((d) => d <= today(settings.timezone), "A day can be closed once it has begun, not before.").safeParse(day);
    if (!date.success) return failure(date.error.issues[0].message);
    const parsed = closingSchema.safeParse(formToObject(formData));
    if (!parsed.success) return validationFailure(parsed.error);
    const { difference } = await closeDay(await actorFor(user), date.data, parsed.data, settings);
    message = `Day closed: ${describeDifference(difference, settings.currency)}.`;
  } catch (error) {
    return handleActionError(error);
  }
  revalidatePath("/", "layout");
  return success(message);
}

export async function reopenDayAction(day: string, reason: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("closing.manage");
    const parsed = requiredText(300, "Give a reason for reopening it").safeParse(reason);
    if (!parsed.success) return failure(parsed.error.issues[0].message);
    const settings = await getSettings();
    await reopenDay(await actorFor(user), requiredDate().parse(day), parsed.data, settings.currency);
  } catch (error) {
    return handleActionError(error);
  }
  revalidatePath("/", "layout");
  return success("Day reopened. Count the cash again and close it.");
}
