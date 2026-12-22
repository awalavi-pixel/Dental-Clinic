"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { handleActionError, success, validationFailure, type ActionResult } from "@/lib/action-result";
import { today } from "@/lib/dates";
import { isStockIn } from "@/lib/inventory";
import { formatQuantity } from "@/lib/money";
import { formToObject } from "@/lib/validation";
import { actorFor, getSettings, requirePermission } from "../auth";
import {
  createItem,
  itemSchema,
  movementSchema,
  newItemSchema,
  recordMovement,
  saveSupplier,
  setItemActive,
  setSupplierActive,
  supplierSchema,
  updateItem,
} from "../services/inventory";

/** Adds an item and opens its page. */
export async function createItemAction(formData: FormData): Promise<ActionResult> {
  let destination: string;
  try {
    const user = await requirePermission("inventory.manage");
    const parsed = newItemSchema.safeParse(formToObject(formData));
    if (!parsed.success) return validationFailure(parsed.error);
    const { id } = await createItem(await actorFor(user), parsed.data);
    destination = `/inventory/${id}`;
  } catch (error) {
    return handleActionError(error);
  }
  revalidatePath("/", "layout");
  redirect(destination);
}

export async function updateItemAction(id: string, formData: FormData): Promise<ActionResult> {
  try {
    const user = await requirePermission("inventory.manage");
    const parsed = itemSchema.safeParse(formToObject(formData));
    if (!parsed.success) return validationFailure(parsed.error);
    await updateItem(await actorFor(user), z.uuid().parse(id), parsed.data);
    revalidatePath("/", "layout");
    return success("Item updated.");
  } catch (error) {
    return handleActionError(error);
  }
}

export async function setItemActiveAction(id: string, active: boolean): Promise<ActionResult> {
  try {
    const user = await requirePermission("inventory.manage");
    await setItemActive(await actorFor(user), z.uuid().parse(id), z.boolean().parse(active));
    revalidatePath("/", "layout");
    return success(active ? "Item reactivated." : "Item deactivated. Its history is kept.");
  } catch (error) {
    return handleActionError(error);
  }
}

export async function recordMovementAction(itemId: string, formData: FormData, submissionId: string): Promise<ActionResult> {
  try {
    const user = await requirePermission("inventory.manage");
    const parsed = movementSchema.safeParse(formToObject(formData));
    if (!parsed.success) return validationFailure(parsed.error);
    const settings = await getSettings();
    const { balance, unit } = await recordMovement(await actorFor(user), z.uuid().parse(itemId), parsed.data, today(settings.timezone), z.uuid().parse(submissionId));
    revalidatePath("/", "layout");
    return success(`${isStockIn(parsed.data.type) ? "Stock added" : "Stock removed"}. ${formatQuantity(balance)} ${unit} now in stock.`);
  } catch (error) {
    return handleActionError(error);
  }
}

export async function saveSupplierAction(id: string | null, formData: FormData): Promise<ActionResult> {
  try {
    const user = await requirePermission("inventory.manage");
    const parsed = supplierSchema.safeParse(formToObject(formData));
    if (!parsed.success) return validationFailure(parsed.error);
    await saveSupplier(await actorFor(user), id === null ? null : z.uuid().parse(id), parsed.data);
    revalidatePath("/", "layout");
    return success(id ? "Supplier updated." : "Supplier added.");
  } catch (error) {
    return handleActionError(error);
  }
}

export async function setSupplierActiveAction(id: string, active: boolean): Promise<ActionResult> {
  try {
    const user = await requirePermission("inventory.manage");
    await setSupplierActive(await actorFor(user), z.uuid().parse(id), z.boolean().parse(active));
    revalidatePath("/", "layout");
    return success(active ? "Supplier reactivated." : "Supplier deactivated.");
  } catch (error) {
    return handleActionError(error);
  }
}
