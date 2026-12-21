"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { handleActionError, success, validationFailure, type ActionResult } from "@/lib/action-result";
import { formToObject } from "@/lib/validation";
import { actorFor, requirePermission, type CurrentUser } from "../auth";
import { createStaff, newStaffSchema, resetStaffPassword, setStaffLogin, staffSchema, updateStaff, type StaffAdmin } from "../services/staff";

async function adminFor(user: CurrentUser): Promise<StaffAdmin> {
  return { ...(await actorFor(user)), role: user.role };
}

/** A temporary password goes back to the administrator once, to hand over in person; it is never stored in clear. */
type Issued = { id?: string; temporaryPassword: string | null };

export async function createStaffAction(formData: FormData): Promise<ActionResult<Issued>> {
  let issued: Issued;
  try {
    const user = await requirePermission("staff.manage");
    const parsed = newStaffSchema.safeParse(formToObject(formData));
    if (!parsed.success) return validationFailure(parsed.error);
    issued = await createStaff(await adminFor(user), parsed.data);
  } catch (error) {
    return handleActionError(error);
  }
  revalidatePath("/", "layout");
  return success("Staff member added.", issued);
}

export async function updateStaffAction(id: string, formData: FormData): Promise<ActionResult> {
  try {
    const user = await requirePermission("staff.manage");
    const parsed = staffSchema.safeParse(formToObject(formData));
    if (!parsed.success) return validationFailure(parsed.error);
    await updateStaff(await adminFor(user), z.uuid().parse(id), parsed.data);
  } catch (error) {
    return handleActionError(error);
  }
  revalidatePath("/", "layout");
  return success("Staff record saved.");
}

export async function setStaffLoginAction(id: string, enabled: boolean): Promise<ActionResult<Issued>> {
  let issued: Issued;
  try {
    const user = await requirePermission("staff.manage");
    issued = await setStaffLogin(await adminFor(user), z.uuid().parse(id), z.boolean().parse(enabled));
  } catch (error) {
    return handleActionError(error);
  }
  revalidatePath("/", "layout");
  return success(enabled ? "Sign-in turned on." : "Sign-in turned off. They were signed out everywhere.", issued);
}

export async function resetStaffPasswordAction(id: string): Promise<ActionResult<Issued>> {
  let issued: Issued;
  try {
    const user = await requirePermission("staff.manage");
    issued = await resetStaffPassword(await adminFor(user), z.uuid().parse(id));
  } catch (error) {
    return handleActionError(error);
  }
  revalidatePath("/", "layout");
  return success("Password reset. They were signed out everywhere.", issued);
}
