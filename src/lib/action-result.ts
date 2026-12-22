import { unstable_rethrow } from "next/navigation";
import { z } from "zod";

export type FieldErrors = Record<string, string[] | undefined>;

export type ActionResult<T = undefined> =
  | { ok: true; message?: string; data?: T }
  | { ok: false; error: string; fieldErrors?: FieldErrors; data?: T };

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

/** An expected failure that staff can act on. Thrown inside a transaction, it rolls everything back. */
export class UserError extends Error {
  /** @param field the form field to correct, named as in validation errors ("procedures.0.teeth") */
  constructor(
    message: string,
    readonly field?: string,
  ) {
    super(message);
  }
}

const CONSTRAINTS: Record<string, UserError> = {
  appointments_no_double_booking: new UserError("This dentist already has an appointment at that time. Choose another time or dentist.", "time"),
  staff_email_unique: new UserError("Another staff member already uses this email address.", "email"),
  treatments_name_unique: new UserError("A treatment with this name already exists.", "name"),
  inventory_sku_unique: new UserError("Another inventory item already uses this SKU.", "sku"),
  inventory_stock_non_negative: new UserError("Stock cannot go below zero. Check the quantity on hand.", "quantity"),
  invoices_amounts_valid: new UserError("The amount paid cannot exceed the invoice total."),
  invoices_void_has_no_payments: new UserError("Void the invoice's payments before voiding the invoice."),
  daily_closings_pkey: new UserError("This day has already been closed."),
  form_submissions_pkey: new UserError("This was already saved: the first attempt went through, only the answer was lost. Check the record before entering it again."),
};

/**
 * What staff are told when the database refuses a change (constraint violations, guarded triggers).
 * Returns null for anything unexpected so the caller can log and report it.
 */
export function describeDatabaseError(error: unknown): UserError | null {
  const pg = findPgError(error);
  if (!pg) return null;
  if (pg.constraint && CONSTRAINTS[pg.constraint]) return CONSTRAINTS[pg.constraint];
  switch (pg.code) {
    case "23505":
      return new UserError("This record already exists.");
    case "23P01":
      return new UserError("This conflicts with an existing booking.");
    case "23514":
      return new UserError("The values entered are not valid for this record.");
    case "23503":
      return new UserError("This record is linked to other records and cannot be changed this way.");
    case "P0001":
      return new UserError(pg.message);
    default:
      return null;
  }
}

/** Shared catch block for server actions: known errors become messages, unknown ones are logged. */
export function handleActionError(error: unknown) {
  unstable_rethrow(error); // never swallow redirect()/notFound() control flow
  const known = error instanceof UserError ? error : describeDatabaseError(error);
  if (known) return failure(known.message, known.field ? { [known.field]: [known.message] } : undefined);
  console.error("[action] unexpected error", error);
  return failure("Something went wrong while saving. Please try again; if it keeps happening, contact the administrator.");
}
