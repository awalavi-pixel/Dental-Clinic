"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { handleActionError, success, validationFailure, type ActionResult } from "@/lib/action-result";
import { pluralize } from "@/lib/utils";
import { formToObject } from "@/lib/validation";
import { actorFor, getSettings, requirePermission } from "../auth";
import { dayOffSchema, removeDayOff, saveDayOff } from "../services/days-off";

export async function saveDayOffAction(id: string | null, formData: FormData): Promise<ActionResult> {
  try {
    const user = await requirePermission("appointments.manage");
    const parsed = dayOffSchema.safeParse(formToObject(formData));
    if (!parsed.success) return validationFailure(parsed.error);
    const { booked } = await saveDayOff(await actorFor(user), id === null ? null : z.uuid().parse(id), parsed.data, (await getSettings()).timezone);
    revalidatePath("/", "layout");
    return success(booked ? `Saved. ${pluralize(booked, "appointment")} on these days ${booked === 1 ? "has" : "have"} to be moved.` : "Days off saved.");
  } catch (error) {
    return handleActionError(error);
  }
}

export async function removeDayOffAction(id: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("appointments.manage");
    await removeDayOff(await actorFor(user), z.uuid().parse(id));
    revalidatePath("/", "layout");
    return success("Days off removed. These days can be booked again.");
  } catch (error) {
    return handleActionError(error);
  }
}
