"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { failure, handleActionError, success, validationFailure, type ActionResult } from "@/lib/action-result";
import { today } from "@/lib/dates";
import { formToObject, requiredText } from "@/lib/validation";
import { actorFor, getSettings, requirePermission } from "../auth";
import { readUpload, storeFile, type UploadResult } from "../files";
import { createExpense, expenseSchema, removeExpense, updateExpense, type ExpenseInput, type Receipt } from "../services/expenses";

type Checked = { ok: true; input: ExpenseInput; receipt: Receipt | null } | { ok: false; result: ActionResult };

/** Validates the form and the receipt file together, so every problem shows at once; then stores the receipt. */
async function checkForm(formData: FormData, timezone: string): Promise<Checked> {
  const parsed = expenseSchema(today(timezone)).safeParse(formToObject(formData));
  const file: UploadResult = await readUpload(formData.get("receipt"));
  if (!parsed.success || !file.ok) {
    const result = parsed.success ? failure("Please correct the highlighted fields.") : validationFailure(parsed.error);
    if (!file.ok) result.fieldErrors = { ...result.fieldErrors, receipt: [file.error] };
    return { ok: false, result };
  }
  const receipt = file.upload ? { key: await storeFile("expenses", file.upload.bytes, file.upload.type), name: file.upload.name, type: file.upload.type } : null;
  return { ok: true, input: parsed.data, receipt };
}

export async function createExpenseAction(formData: FormData, submissionId: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("expenses.manage");
    const settings = await getSettings();
    const checked = await checkForm(formData, settings.timezone);
    if (!checked.ok) return checked.result;
    await createExpense(await actorFor(user), checked.input, checked.receipt, settings.currency, z.uuid().parse(submissionId));
  } catch (error) {
    return handleActionError(error);
  }
  revalidatePath("/", "layout");
  return success("Expense recorded.");
}

export async function updateExpenseAction(id: string, formData: FormData): Promise<ActionResult> {
  try {
    const user = await requirePermission("expenses.manage");
    const settings = await getSettings();
    const checked = await checkForm(formData, settings.timezone);
    if (!checked.ok) return checked.result;
    await updateExpense(await actorFor(user), z.uuid().parse(id), checked.input, checked.receipt, settings.currency);
  } catch (error) {
    return handleActionError(error);
  }
  revalidatePath("/", "layout");
  return success("Expense updated.");
}

export async function removeExpenseAction(id: string, reason: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("expenses.manage");
    const parsed = requiredText(300, "Give a reason for removing it").safeParse(reason);
    if (!parsed.success) return failure(parsed.error.issues[0].message);
    const settings = await getSettings();
    await removeExpense(await actorFor(user), z.uuid().parse(id), parsed.data, settings.currency);
  } catch (error) {
    return handleActionError(error);
  }
  revalidatePath("/", "layout");
  return success("Expense removed. It stays in the records, marked removed.");
}
