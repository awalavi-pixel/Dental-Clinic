import { and, asc, desc, eq, gt, gte, isNull, lte, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import { db, type Transaction } from "@/lib/db";
import { communications, followUps, patients, staff, treatments } from "@/lib/db/schema";
import { UserError } from "@/lib/action-result";
import { PRIORITIES, type Priority } from "@/lib/billing";
import { addDays, formatDate, rangeToUtc, startOfMonth } from "@/lib/dates";
import { optionalText, optionalUuid, requiredDate, requiredText, uuid } from "@/lib/validation";
import { escapeLike, phoneVariants } from "@/lib/search-query";
import { audit, diff, type Actor } from "./audit";
import { requireActivePatient } from "./patients";
import { requireDentist } from "./staff";

/* -------------------------------------------------------------- validation */

/** What staff enter for a follow-up; shared with treatment recording. */
export const followUpDetailsSchema = z.object({
  dueDate: requiredDate(),
  reason: requiredText(300, "Give the reason for the follow-up"),
  priority: z.enum(PRIORITIES),
  notes: optionalText(1000),
});

export const followUpEditSchema = followUpDetailsSchema.extend({ dentistId: optionalUuid(), treatmentId: optionalUuid() });
export type FollowUpEditInput = z.infer<typeof followUpEditSchema>;
export type FollowUpEditFormInput = z.input<typeof followUpEditSchema>;

export const newFollowUpSchema = followUpEditSchema.extend({ patientId: uuid("Select the patient") });
export type NewFollowUpInput = z.infer<typeof newFollowUpSchema>;
export type NewFollowUpFormInput = z.input<typeof newFollowUpSchema>;

/** The outcome when completing, or the reason when cancelling. */
export const followUpNoteSchema = requiredText(500, "Describe what happened");

/* ------------------------------------------------------------------ writes */

export type FollowUpDraft = {
  patientId: string;
  treatmentRecordId: string | null;
  treatmentId: string | null;
  dentistId: string | null;
  dueDate: string;
  reason: string;
  priority: Priority;
  notes: string | null;
};

function checkDueDate(dueDate: string, today: string) {
  if (dueDate < today) throw new UserError("The follow-up date must be today or later.");
}

/** Schedules a follow-up inside the caller's transaction. */
export async function insertFollowUp(tx: Transaction, actor: Actor, draft: FollowUpDraft, patientLabel: string): Promise<{ id: string }> {
  const [row] = await tx
    .insert(followUps)
    .values({ ...draft, createdById: actor.id })
    .returning({ id: followUps.id });
  await audit(tx, actor, {
    action: "followup.create",
    entityType: "follow_up",
    entityId: row.id,
    patientId: draft.patientId,
    summary: `Scheduled a follow-up for ${patientLabel} on ${formatDate(draft.dueDate)}: ${draft.reason}`,
  });
  return row;
}

export async function createFollowUp(actor: Actor, input: NewFollowUpInput, today: string): Promise<{ id: string }> {
  checkDueDate(input.dueDate, today);
  return db.transaction(async (tx) => {
    const patient = await requireActivePatient(tx, input.patientId);
    if (input.dentistId) await requireDentist(tx, input.dentistId);
    return insertFollowUp(
      tx,
      actor,
      {
        patientId: input.patientId,
        treatmentRecordId: null,
        treatmentId: input.treatmentId,
        dentistId: input.dentistId,
        dueDate: input.dueDate,
        reason: input.reason,
        priority: input.priority,
        notes: input.notes,
      },
      `${patient.name} (${patient.code})`,
    );
  });
}

/** Locks a follow-up that is still pending and returns it with the patient's name. */
async function lockPending(tx: Transaction, id: string) {
  const [row] = await tx
    .select({
      patientId: followUps.patientId,
      patientName: patients.fullName,
      status: followUps.status,
      dueDate: followUps.dueDate,
      reason: followUps.reason,
      priority: followUps.priority,
      notes: followUps.notes,
      dentistId: followUps.dentistId,
      treatmentId: followUps.treatmentId,
    })
    .from(followUps)
    .innerJoin(patients, eq(patients.id, followUps.patientId))
    .where(eq(followUps.id, id))
    .for("update", { of: followUps });
  if (!row) throw new UserError("Follow-up not found.");
  if (row.status !== "pending") throw new UserError(`This follow-up is already ${row.status}.`);
  return row;
}

export async function updateFollowUp(actor: Actor, id: string, input: FollowUpEditInput, today: string): Promise<void> {
  await db.transaction(async (tx) => {
    const row = await lockPending(tx, id);
    // An overdue follow-up can still be edited; only a new date has to be in the future.
    if (input.dueDate !== row.dueDate) checkDueDate(input.dueDate, today);
    if (input.dentistId && input.dentistId !== row.dentistId) await requireDentist(tx, input.dentistId);
    const after = { dueDate: input.dueDate, reason: input.reason, priority: input.priority, notes: input.notes, dentistId: input.dentistId, treatmentId: input.treatmentId };
    const changes = diff(row, after);
    if (!Object.keys(changes).length) return;
    await tx.update(followUps).set(after).where(eq(followUps.id, id));
    await audit(tx, actor, {
      action: "followup.update",
      entityType: "follow_up",
      entityId: id,
      patientId: row.patientId,
      summary: changes.dueDate
        ? `Moved the follow-up for ${row.patientName} (${input.reason}) from ${formatDate(row.dueDate)} to ${formatDate(input.dueDate)}`
        : `Updated the follow-up for ${row.patientName} (${input.reason})`,
      changes,
    });
  });
}

export async function completeFollowUp(actor: Actor, id: string, outcome: string): Promise<void> {
  await db.transaction(async (tx) => {
    const row = await lockPending(tx, id);
    await tx.update(followUps).set({ status: "completed", outcome, completedAt: new Date(), completedById: actor.id }).where(eq(followUps.id, id));
    await audit(tx, actor, {
      action: "followup.complete",
      entityType: "follow_up",
      entityId: id,
      patientId: row.patientId,
      summary: `Completed the follow-up for ${row.patientName} (${row.reason}): ${outcome}`,
    });
  });
}

export async function cancelFollowUp(actor: Actor, id: string, reason: string): Promise<void> {
  await db.transaction(async (tx) => {
    const row = await lockPending(tx, id);
    await tx.update(followUps).set({ status: "cancelled", outcome: reason, cancelledAt: new Date() }).where(eq(followUps.id, id));
    await audit(tx, actor, {
      action: "followup.cancel",
      entityType: "follow_up",
      entityId: id,
      patientId: row.patientId,
      summary: `Cancelled the follow-up for ${row.patientName} (${row.reason}): ${reason}`,
    });
  });
}

/* ------------------------------------------------------------------- reads */

/** A pending follow-up, for booking its appointment. */
export async function getPendingFollowUp(id: string) {
  const [row] = await db
    .select({ id: followUps.id, patientId: followUps.patientId, reason: followUps.reason, treatmentId: followUps.treatmentId, dentistId: followUps.dentistId, status: followUps.status })
    .from(followUps)
    .where(eq(followUps.id, id));
  return row && row.status === "pending" ? row : null;
}

export const FOLLOW_UP_VIEWS = ["attention", "upcoming", "completed", "cancelled"] as const;
export type FollowUpView = (typeof FOLLOW_UP_VIEWS)[number];
export const FOLLOW_UPS_PAGE_SIZE = 50;

export type FollowUpFilters = { view: FollowUpView; q?: string; dentistId?: string; priority?: Priority; page: number };

const dentist = alias(staff, "dentist");
const completer = alias(staff, "completer");

const followUpColumns = {
  id: followUps.id,
  patientId: followUps.patientId,
  patientName: patients.fullName,
  patientCode: patients.patientCode,
  phone: patients.phone,
  whatsapp: patients.whatsapp,
  dueDate: followUps.dueDate,
  reason: followUps.reason,
  priority: followUps.priority,
  status: followUps.status,
  notes: followUps.notes,
  outcome: followUps.outcome,
  dentistId: followUps.dentistId,
  dentistName: dentist.fullName,
  treatmentId: followUps.treatmentId,
  treatmentName: treatments.name,
  lastContactedAt: followUps.lastContactedAt,
  completedAt: followUps.completedAt,
  completedByName: completer.fullName,
  cancelledAt: followUps.cancelledAt,
  contactCount: sql<number>`(select count(*)::int from ${communications} where ${communications.followUpId} = ${followUps.id})`,
};

export type FollowUpRow = Awaited<ReturnType<typeof listPatientFollowUps>>[number];

function viewCondition(view: FollowUpView, today: string): SQL {
  switch (view) {
    case "attention":
      return and(eq(followUps.status, "pending"), lte(followUps.dueDate, today))!;
    case "upcoming":
      return and(eq(followUps.status, "pending"), gt(followUps.dueDate, today))!;
    case "completed":
      return eq(followUps.status, "completed");
    case "cancelled":
      return eq(followUps.status, "cancelled");
  }
}

function viewOrder(view: FollowUpView): SQL[] {
  switch (view) {
    case "attention":
      return [asc(followUps.dueDate), desc(followUps.priority)];
    case "upcoming":
      return [asc(followUps.dueDate), desc(followUps.priority)];
    case "completed":
      return [desc(followUps.completedAt)];
    case "cancelled":
      return [desc(followUps.cancelledAt)];
  }
}

export async function listFollowUps(filters: FollowUpFilters, today: string) {
  const conditions: SQL[] = [isNull(patients.deletedAt), viewCondition(filters.view, today)];
  if (filters.q) {
    const like = `%${escapeLike(filters.q.toLowerCase())}%`;
    conditions.push(
      or(sql`${patients.searchText} like ${like}`, sql`lower(${followUps.reason}) like ${like}`, ...phoneVariants(filters.q).map((v) => sql`${patients.searchText} like ${`%${v}%`}`))!,
    );
  }
  if (filters.dentistId) conditions.push(eq(followUps.dentistId, filters.dentistId));
  if (filters.priority) conditions.push(eq(followUps.priority, filters.priority));
  const where = and(...conditions);

  const [rows, [{ total }]] = await Promise.all([
    db
      .select(followUpColumns)
      .from(followUps)
      .innerJoin(patients, eq(patients.id, followUps.patientId))
      .leftJoin(dentist, eq(dentist.id, followUps.dentistId))
      .leftJoin(completer, eq(completer.id, followUps.completedById))
      .leftJoin(treatments, eq(treatments.id, followUps.treatmentId))
      .where(where)
      .orderBy(...viewOrder(filters.view))
      .limit(FOLLOW_UPS_PAGE_SIZE)
      .offset((filters.page - 1) * FOLLOW_UPS_PAGE_SIZE),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(followUps)
      .innerJoin(patients, eq(patients.id, followUps.patientId))
      .where(where),
  ]);
  return { rows, total };
}

/** Counts for the follow-up board: what needs attention now and what was done this month. */
export async function followUpSummary(today: string, timeZone: string) {
  const monthStart = rangeToUtc(startOfMonth(today), today, timeZone).start;
  const [row] = await db
    .select({
      overdue: sql<number>`count(*) filter (where ${followUps.status} = 'pending' and ${followUps.dueDate} < ${today})::int`,
      dueToday: sql<number>`count(*) filter (where ${followUps.status} = 'pending' and ${followUps.dueDate} = ${today})::int`,
      nextWeek: sql<number>`count(*) filter (where ${followUps.status} = 'pending' and ${followUps.dueDate} > ${today} and ${followUps.dueDate} <= ${addDays(today, 7)})::int`,
      completedThisMonth: sql<number>`count(*) filter (where ${followUps.status} = 'completed' and ${followUps.completedAt} >= ${monthStart})::int`,
    })
    .from(followUps)
    .innerJoin(patients, eq(patients.id, followUps.patientId))
    .where(and(isNull(patients.deletedAt), or(eq(followUps.status, "pending"), gte(followUps.completedAt, monthStart))));
  return row;
}

/** A patient's follow-ups: pending ones by due date first, then the rest, most recent first. */
export async function listPatientFollowUps(patientId: string) {
  return db
    .select(followUpColumns)
    .from(followUps)
    .innerJoin(patients, eq(patients.id, followUps.patientId))
    .leftJoin(dentist, eq(dentist.id, followUps.dentistId))
    .leftJoin(completer, eq(completer.id, followUps.completedById))
    .leftJoin(treatments, eq(treatments.id, followUps.treatmentId))
    .where(eq(followUps.patientId, patientId))
    .orderBy(sql`${followUps.status} = 'pending' desc`, sql`case when ${followUps.status} = 'pending' then ${followUps.dueDate} end asc`, desc(followUps.dueDate))
    .limit(100);
}
