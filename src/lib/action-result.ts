import { unstable_rethrow } from "next/navigation";
import { z } from "zod";

export type FieldErrors = Record<string, string[] | undefined>;

export type ActionResult<T = undefined> =
  | { ok: true; message?: string; data?: T }
  | { ok: false; error: string; fieldErrors?: FieldErrors; data?: T };

export const idle: ActionResult<never> | null = null;

export function failure(error: string, fieldErrors?: FieldErrors): { ok: false; error: string; fieldErrors?: FieldErrors } {
  return { ok: false, error, fieldErrors };
}

export function success<T>(message?: string, data?: T): ActionResult<T> {
  return { ok: true, message, data };
}

/** Field errors are keyed by the dotted path of the field ("phone", "procedures.0.unitPrice"). */
export function validationFailure(error: z.ZodError) {
  const fieldErrors: FieldErrors = {};
  let formError: string | undefined;
  for (const issue of error.issues) {
    if (issue.path.length === 0) {
      formError ??= issue.message;
      continue;
    }
    const key = issue.path.join(".");
    (fieldErrors[key] ??= []).push(issue.message);
  }
  return failure(formError ?? "Please correct the highlighted fields.", fieldErrors);
}

type PgError = { code: string; constraint?: string; message: string; detail?: string };

function findPgError(error: unknown): PgError | null {
  let current: unknown = error;
  for (let depth = 0; current && depth < 5; depth++) {
    const c = current as Partial<PgError> & { cause?: unknown };
    if (typeof c.code === "string" && /^[0-9A-Z]{5}$/.test(c.code)) return c as PgError;
    current = c.cause;
  }
  return null;
}

const CONSTRAINT_MESSAGES: Record<string, string> = {
  appointments_no_double_booking: "This dentist already has an appointment at that time. Choose another time or dentist.",
  staff_email_unique: "Another staff member already uses this email address.",
  treatments_name_unique: "A treatment with this name already exists.",
  inventory_sku_unique: "Another inventory item already uses this SKU.",
  inventory_stock_non_negative: "Stock cannot go below zero. Check the quantity on hand.",
  invoices_amounts_valid: "The amount paid cannot exceed the invoice total.",
  invoices_void_has_no_payments: "Void the invoice's payments before voiding the invoice.",
  daily_closings_pkey: "This day has already been closed.",
};

/**
 * Translates expected database errors (constraint violations, guarded triggers) into messages for
 * staff. Returns null for anything unexpected so the caller can log and report it.
 */
export function describeDatabaseError(error: unknown): string | null {
  const pg = findPgError(error);
  if (!pg) return null;
  if (pg.constraint && CONSTRAINT_MESSAGES[pg.constraint]) return CONSTRAINT_MESSAGES[pg.constraint];
  switch (pg.code) {
    case "23505":
      return "This record already exists.";
    case "23P01":
      return "This conflicts with an existing booking.";
    case "23514":
      return "The values entered are not valid for this record.";
    case "23503":
      return "This record is linked to other records and cannot be changed this way.";
    case "P0001":
      return pg.message;
    default:
      return null;
  }
}

/** Shared catch block for server actions: known errors become messages, unknown ones are logged. */
export function handleActionError(error: unknown): { ok: false; error: string } {
  unstable_rethrow(error); // never swallow redirect()/notFound() control flow
  const known = describeDatabaseError(error);
  if (known) return { ok: false, error: known };
  if (error instanceof UserError) return { ok: false, error: error.message };
  console.error("[action] unexpected error", error);
  return { ok: false, error: "Something went wrong while saving. Please try again; if it keeps happening, contact the administrator." };
}

/** An expected, user-facing failure thrown from inside a transaction (rolls it back). */
export class UserError extends Error {}
