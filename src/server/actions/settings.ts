"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { failure, handleActionError, success, UserError, validationFailure, type ActionResult } from "@/lib/action-result";
import { formToObject } from "@/lib/validation";
import { actorFor, requirePermission, type CurrentUser } from "../auth";
import { readUpload } from "../files";
import { logoImage } from "../images";
import {
  alertsSchema,
  billingSchema,
  documentsSchema,
  hoursSchema,
  profileSchema,
  remindersSchema,
  rolePermissionsSchema,
  saveLogo,
  sessionsSchema,
  setRolePermissions,
  templatesSchema,
  updateReminderSettings,
  updateSettings,
} from "../services/settings";

type SettingsValues = Parameters<typeof updateSettings>[2];

/** Checks and saves one settings form. `section` completes the audit entry "Changed …". */
async function saveSection(formData: FormData, schema: z.ZodType<SettingsValues>, section: string, message: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("settings.manage");
    const parsed = schema.safeParse(formToObject(formData));
    if (!parsed.success) return validationFailure(parsed.error);
    await updateSettings(await actorFor(user), section, parsed.data);
    revalidatePath("/", "layout");
    return success(message);
  } catch (error) {
    return handleActionError(error);
  }
}

export async function updateProfileAction(formData: FormData): Promise<ActionResult> {
  return saveSection(formData, profileSchema, "the clinic profile", "Clinic profile saved.");
}

export async function updateHoursAction(formData: FormData): Promise<ActionResult> {
  return saveSection(formData, hoursSchema, "opening hours and booking", "Hours and booking saved.");
}

export async function updateBillingAction(formData: FormData): Promise<ActionResult> {
  return saveSection(formData, billingSchema, "billing and numbering", "Billing and numbering saved.");
}

export async function updateDocumentsAction(formData: FormData): Promise<ActionResult> {
  return saveSection(formData, documentsSchema, "the texts on invoices and prescriptions", "Document texts saved.");
}

export async function updateTemplatesAction(formData: FormData): Promise<ActionResult> {
  return saveSection(formData, templatesSchema, "the message texts", "Message texts saved.");
}

export async function updateAlertsAction(formData: FormData): Promise<ActionResult> {
  return saveSection(formData, alertsSchema, "staff alerts", "Staff alerts saved.");
}

export async function updateSessionsAction(formData: FormData): Promise<ActionResult> {
  return saveSection(formData, sessionsSchema, "automatic sign-out", "Automatic sign-out saved.");
}

export async function updateRemindersAction(formData: FormData): Promise<ActionResult> {
  try {
    const user = await requirePermission("settings.manage");
    const parsed = remindersSchema.safeParse(formToObject(formData));
    if (!parsed.success) return validationFailure(parsed.error);
    await updateReminderSettings(await actorFor(user), parsed.data);
    revalidatePath("/", "layout");
    return success(parsed.data.remindersEnabled ? "Reminders saved. Upcoming appointments are planned again." : "Automatic reminders are off.");
  } catch (error) {
    return handleActionError(error);
  }
}

export async function saveLogoAction(formData: FormData): Promise<ActionResult> {
  try {
    const user = await requirePermission("settings.manage");
    const logoError = (message: string) => failure(message, { logo: [message] });
    const file = await readUpload(formData.get("logo"), "picture");
    if (!file.ok) return logoError(file.error);
    if (!file.upload) return logoError("Choose a picture");
    await saveLogo(await actorFor(user), await logoImage(file.upload.bytes));
    revalidatePath("/", "layout");
    return success("Logo saved.");
  } catch (error) {
    return handleActionError(error);
  }
}

export async function removeLogoAction(): Promise<ActionResult> {
  try {
    const user = await requirePermission("settings.manage");
    await saveLogo(await actorFor(user), null);
    revalidatePath("/", "layout");
    return success("Logo removed.");
  } catch (error) {
    return handleActionError(error);
  }
}

/** Roles decide who may see and change everything else, so only an owner changes them, whatever a role allows. */
function requireOwner(user: CurrentUser): void {
  if (user.role !== "owner") throw new UserError("Only the clinic owner can change what roles may do.");
}

export async function setRolePermissionsAction(role: string, permissions: string[]): Promise<ActionResult> {
  try {
    const user = await requirePermission("settings.manage");
    requireOwner(user);
    const parsed = rolePermissionsSchema.safeParse({ role, permissions });
    if (!parsed.success) return failure(parsed.error.issues[0].message);
    await setRolePermissions(await actorFor(user), parsed.data.role, parsed.data.permissions);
    revalidatePath("/", "layout");
    return success("Permissions saved. They apply from the next page each person opens.");
  } catch (error) {
    return handleActionError(error);
  }
}
