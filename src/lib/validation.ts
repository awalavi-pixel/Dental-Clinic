import { z } from "zod";
import { DISCOUNT_KINDS } from "./billing";
import { isDateString, isTimeString } from "./dates";
import { money } from "./money";

// Format checks on amounts and dates abort when they fail, so later refinements (and object-level checks
// such as refineLineDiscount) never parse malformed text: decimal.js throws on text that is not a number.

const blankToNull = (v: unknown) => (v == null || (typeof v === "string" && v.trim() === "") ? null : v);

export const requiredText = (max = 200, message = "Required") => z.string().trim().min(1, message).max(max, `Maximum ${max} characters`);

export const optionalText = (max = 4000) =>
  z.preprocess(blankToNull, z.string().trim().max(max, `Maximum ${max} characters`).nullable());

export const requiredDate = (message = "Enter a valid date") =>
  z.string().trim().refine(isDateString, { error: message, abort: true });

export const optionalDate = () => z.preprocess(blankToNull, z.string().trim().refine(isDateString, "Enter a valid date").nullable());

export const requiredTime = () => z.string().trim().refine(isTimeString, "Enter a valid time");

export const phone = (message = "Enter a valid phone number") =>
  z.string().trim().regex(/^\+?[\d\s()-]{7,20}$/, message).refine((v) => v.replace(/\D/g, "").length >= 7, message);

export const optionalPhone = () => z.preprocess(blankToNull, phone().nullable());

/** A national identity card number, always kept as "42101-1234567-1" however it was typed. */
export const optionalCnic = () =>
  z.preprocess(
    blankToNull,
    z
      .string()
      .trim()
      .regex(/^\d{5}-?\d{7}-?\d$/, "CNIC format: 42101-1234567-1")
      .transform((v) => v.replace(/^(\d{5})-?(\d{7})-?(\d)$/, "$1-$2-$3"))
      .nullable(),
  );

export const optionalEmail = () => z.preprocess(blankToNull, z.email("Enter a valid email address").max(200).nullable());

export const uuid = (message = "Select an option") => z.uuid(message);

export const optionalUuid = () => z.preprocess(blankToNull, z.uuid("Invalid selection").nullable());

/** Money entered by staff: up to 2 decimal places, no negatives, no thousands separators required. */
export const amount = (message = "Enter a valid amount") =>
  z.preprocess(
    (v) => (typeof v === "string" ? v.replace(/,/g, "").trim() : typeof v === "number" ? String(v) : v),
    z.string().regex(/^\d{1,12}(\.\d{1,2})?$/, { error: message, abort: true }),
  );

export const optionalAmount = () =>
  z.preprocess(
    (v) => (typeof v === "string" ? (v.replace(/,/g, "").trim() === "" ? null : v.replace(/,/g, "").trim()) : (v ?? null)),
    z.string().regex(/^\d{1,12}(\.\d{1,2})?$/, { error: "Enter a valid amount", abort: true }).nullable(),
  );

export const optionalDiscountKind = () => z.preprocess(blankToNull, z.enum(DISCOUNT_KINDS).nullable());

type DiscountedLine = { quantity: number; unitPrice: string; discountKind: "percent" | "fixed" | null; discountValue: string | null };

/** superRefine for a priced line: the discount needs a value, at most 100% or at most the line amount. */
export function refineLineDiscount(line: DiscountedLine, ctx: z.core.$RefinementCtx<DiscountedLine>) {
  if (!line.discountKind) return;
  if (!line.discountValue) {
    ctx.addIssue({ code: "custom", path: ["discountValue"], message: "Enter the discount" });
  } else if (line.discountKind === "percent" && money(line.discountValue).greaterThan(100)) {
    ctx.addIssue({ code: "custom", path: ["discountValue"], message: "At most 100%" });
  } else if (line.discountKind === "fixed" && money(line.discountValue).greaterThan(money(line.unitPrice).times(line.quantity))) {
    ctx.addIssue({ code: "custom", path: ["discountValue"], message: "More than the price" });
  }
}

/** Hours to the quarter, such as 1.5. */
export const optionalHours = (min: number, max: number) =>
  z.preprocess(
    blankToNull,
    z.coerce
      .number({ message: "Enter a number of hours" })
      .min(min, `At least ${min} hours`)
      .max(max, `At most ${max} hours`)
      .multipleOf(0.25, "Use whole, half or quarter hours, such as 1.5")
      .nullable(),
  );

export const quantity = () => z.coerce.number().refine((n) => Number.isFinite(n) && n > 0, "Enter a quantity above zero");

const stockNumber = (message: string) =>
  z.preprocess(
    (v) => (typeof v === "string" ? v.replace(/,/g, "").trim() : typeof v === "number" ? String(v) : v),
    z.string().regex(/^\d{1,10}(\.\d{1,2})?$/, { error: message, abort: true }),
  );

/** A quantity of stock moved: above zero, up to 2 decimal places (numeric(12,2)). */
export const stockQuantity = () => stockNumber("Enter a quantity above zero").refine((v) => money(v).greaterThan(0), "Enter a quantity above zero");

/** A stock level such as a minimum or opening stock: zero or more. */
export const stockLevel = () => stockNumber("Enter a quantity (0 or more)");

/** A group of checkboxes with one name: none, one or several values. */
export const listOf = <T extends z.ZodType>(item: T) => z.preprocess((v) => (v == null ? [] : Array.isArray(v) ? v : [v]), z.array(item));

/** Whether the fonts of the PDF documents have every character: they cover Western European letters only, so no Urdu and no emoji. */
export const isPrintable = (text: string) => /^[\n\r\t\x20-\x7e\xa0-\xff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]*$/.test(text);
export const UNPRINTABLE = "Printed on documents, which support English letters and common symbols only";

export const checkbox = () => z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean());

/** Converts FormData to a plain object; repeated keys become arrays. */
export function formToObject(formData: FormData): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of formData.entries()) {
    if (key.startsWith("$ACTION")) continue;
    if (key in out) {
      const existing = out[key];
      out[key] = Array.isArray(existing) ? [...existing, value] : [existing, value];
    } else {
      out[key] = value;
    }
  }
  return out;
}

export function formArray(formData: FormData, key: string): string[] {
  return formData.getAll(key).filter((v): v is string => typeof v === "string" && v !== "");
}
