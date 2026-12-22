import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { db, type Transaction } from "@/lib/db";
import { doctors, staff, treatmentPlanItems, treatmentPlans, treatmentRecords, treatments } from "@/lib/db/schema";
import { UserError } from "@/lib/action-result";
import { formatDate, today } from "@/lib/dates";
import { formatMoney, money, sum, toDb } from "@/lib/money";
import { isTooth, sortTeeth } from "@/lib/teeth";
import { amount, optionalText, optionalUuid, requiredText, uuid } from "@/lib/validation";
import { audit, type Actor } from "./audit";
import { requireActivePatient } from "./patients";
import { requireOpenRecord, type RecordActor } from "./record-access";
import type { ClinicSettings } from "./settings";

export const PLAN_STATUSES = ["proposed", "accepted", "in_progress", "completed", "cancelled"] as const;
export type PlanStatus = (typeof PLAN_STATUSES)[number];

/** Status changes staff make by hand; "in progress" is set automatically when treatment starts. */
const PLAN_TRANSITIONS: Record<PlanStatus, PlanStatus[]> = {
  proposed: ["accepted", "cancelled"],
  accepted: ["completed", "cancelled"],
  in_progress: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
};

export const planItemSchema = z.object({
  treatmentId: optionalUuid(),
  description: requiredText(200, "Describe the procedure"),
  teeth: z.array(z.string().refine(isTooth, "Unknown tooth")).max(32),
  estimatedCost: amount("Enter the estimate"),
  phase: z.coerce.number().int().min(1).max(9),
});

export const planSchema = z.object({
  title: requiredText(150, "Give the plan a title"),
  dentistId: optionalUuid(),
  notes: optionalText(2000),
  items: z.array(planItemSchema).min(1, "Add at least one procedure").max(40, "At most 40 procedures"),
});

export type PlanInput = z.infer<typeof planSchema>;
export type PlanFormInput = z.input<typeof planSchema>;

function planTotal(items: { estimatedCost: string }[]) {
  return sum(items.map((i) => i.estimatedCost));
}

/** Adds procedures to a plan, after the ones it has. */
async function insertItems(tx: Transaction, planId: string, items: PlanInput["items"]) {
  if (items.some((i) => i.treatmentId)) {
    const ids = [...new Set(items.map((i) => i.treatmentId).filter((id): id is string => !!id))];
    const found = await tx.select({ id: treatments.id }).from(treatments).where(inArray(treatments.id, ids));
    if (found.length !== ids.length) throw new UserError("A selected treatment no longer exists.");
  }
  const position = await tx.$count(treatmentPlanItems, eq(treatmentPlanItems.planId, planId));
  await tx.insert(treatmentPlanItems).values(
    items.map((item, i) => ({
      planId,
      treatmentId: item.treatmentId,
      description: item.description,
      toothNumbers: sortTeeth(item.teeth),
      estimatedCost: toDb(money(item.estimatedCost)),
      phase: item.phase,
      sortOrder: position + i,
    })),
  );
}

export async function createPlan(actor: RecordActor, patientId: string, input: PlanInput, settings: ClinicSettings): Promise<{ id: string }> {
  return db.transaction(async (tx) => {
    const patient = await requireActivePatient(tx, patientId);
    await requireOpenRecord(tx, actor, patientId);
    const [plan] = await tx
      .insert(treatmentPlans)
      .values({ patientId, dentistId: input.dentistId, title: input.title, notes: input.notes, createdById: actor.id })
      .returning({ id: treatmentPlans.id });
    await insertItems(tx, plan.id, input.items);
    await audit(tx, actor, {
      action: "plan.create",
      entityType: "treatment_plan",
      entityId: plan.id,
      patientId,
      summary: `Proposed treatment plan "${input.title}" for ${patient.name} (${patient.code}): ${input.items.length} procedures, estimate ${formatMoney(planTotal(input.items), settings.currency)}`,
    });
    return plan;
  });
}

export const toothPlanSchema = z.object({ treatmentId: uuid("Select a treatment"), estimatedCost: amount("Enter the estimate") });

/**
 * Plans a treatment for one tooth. It joins the patient's newest proposal, or starts one, so that what is
 * found tooth by tooth ends up in a single plan. A plan the patient has accepted is left as it is.
 */
export async function planForTooth(tx: Transaction, actor: Actor, patient: { id: string; name: string; code: string }, tooth: string, input: z.infer<typeof toothPlanSchema>, settings: ClinicSettings): Promise<void> {
  const [treatment] = await tx.select({ name: treatments.name }).from(treatments).where(eq(treatments.id, input.treatmentId));
  if (!treatment) throw new UserError("This treatment no longer exists.", "planned.treatmentId");
  let [plan] = await tx
    .select({ id: treatmentPlans.id, title: treatmentPlans.title })
    .from(treatmentPlans)
    .where(and(eq(treatmentPlans.patientId, patient.id), eq(treatmentPlans.status, "proposed")))
    .orderBy(desc(treatmentPlans.createdAt))
    .limit(1)
    .for("update");
  if (!plan) {
    const [dentist] = await tx.select({ id: doctors.staffId }).from(doctors).where(eq(doctors.staffId, actor.id));
    [plan] = await tx
      .insert(treatmentPlans)
      .values({ patientId: patient.id, dentistId: dentist?.id, title: `Treatment plan, ${formatDate(today(settings.timezone))}`, createdById: actor.id })
      .returning({ id: treatmentPlans.id, title: treatmentPlans.title });
  }
  await insertItems(tx, plan.id, [{ treatmentId: input.treatmentId, description: treatment.name, teeth: [tooth], estimatedCost: input.estimatedCost, phase: 1 }]);
  await audit(tx, actor, {
    action: "plan.add_item",
    entityType: "treatment_plan",
    entityId: plan.id,
    patientId: patient.id,
    summary: `Planned ${treatment.name} on tooth ${tooth} for ${patient.name} (${patient.code}) in "${plan.title}", estimate ${formatMoney(input.estimatedCost, settings.currency)}`,
  });
}

/** A proposed plan can be rewritten freely; once accepted, its items change only through treatment. */
export async function updatePlan(actor: RecordActor, planId: string, input: PlanInput, settings: ClinicSettings): Promise<void> {
  await db.transaction(async (tx) => {
    const [plan] = await tx.select().from(treatmentPlans).where(eq(treatmentPlans.id, planId)).for("update");
    if (!plan) throw new UserError("Treatment plan not found.");
    if (plan.status !== "proposed") throw new UserError("Only a proposed plan can be edited.");
    const patient = await requireActivePatient(tx, plan.patientId);
    await requireOpenRecord(tx, actor, plan.patientId);
    await tx.update(treatmentPlans).set({ title: input.title, dentistId: input.dentistId, notes: input.notes }).where(eq(treatmentPlans.id, planId));
    await tx.delete(treatmentPlanItems).where(eq(treatmentPlanItems.planId, planId));
    await insertItems(tx, planId, input.items);
    await audit(tx, actor, {
      action: "plan.update",
      entityType: "treatment_plan",
      entityId: planId,
      patientId: plan.patientId,
      summary: `Revised treatment plan "${input.title}" for ${patient.name} (${patient.code}): ${input.items.length} procedures, estimate ${formatMoney(planTotal(input.items), settings.currency)}`,
    });
  });
}

const STATUS_VERB: Record<PlanStatus, string> = {
  proposed: "Proposed",
  accepted: "Patient accepted",
  in_progress: "Started",
  completed: "Completed",
  cancelled: "Cancelled",
};

export async function setPlanStatus(actor: RecordActor, planId: string, next: PlanStatus): Promise<void> {
  await db.transaction(async (tx) => {
    const [plan] = await tx.select().from(treatmentPlans).where(eq(treatmentPlans.id, planId)).for("update");
    if (!plan) throw new UserError("Treatment plan not found.");
    if (!PLAN_TRANSITIONS[plan.status].includes(next)) throw new UserError(`A ${plan.status.replace("_", " ")} plan cannot be marked ${next.replace("_", " ")}.`);
    const patient = await requireActivePatient(tx, plan.patientId);
    await requireOpenRecord(tx, actor, plan.patientId);
    const now = new Date();
    await tx
      .update(treatmentPlans)
      .set({ status: next, ...(next === "accepted" ? { acceptedAt: now } : {}), ...(next === "completed" ? { completedAt: now } : {}) })
      .where(eq(treatmentPlans.id, planId));
    if (next === "completed" || next === "cancelled") {
      // Procedures not done by now will not be done under this plan.
      await tx
        .update(treatmentPlanItems)
        .set({ status: "cancelled" })
        .where(and(eq(treatmentPlanItems.planId, planId), eq(treatmentPlanItems.status, "planned")));
    }
    await audit(tx, actor, {
      action: `plan.${next}`,
      entityType: "treatment_plan",
      entityId: planId,
      patientId: plan.patientId,
      summary: `${STATUS_VERB[next]} treatment plan "${plan.title}" for ${patient.name} (${patient.code})`,
      changes: { status: { from: plan.status, to: next } },
    });
  });
}

/** Cancels a planned procedure, or restores a cancelled one that was never performed. */
export async function setPlanItemCancelled(actor: RecordActor, itemId: string, cancelled: boolean): Promise<void> {
  await db.transaction(async (tx) => {
    const [item] = await tx
      .select({ id: treatmentPlanItems.id, status: treatmentPlanItems.status, description: treatmentPlanItems.description, recordId: treatmentPlanItems.treatmentRecordId, planId: treatmentPlans.id, planStatus: treatmentPlans.status, patientId: treatmentPlans.patientId, title: treatmentPlans.title })
      .from(treatmentPlanItems)
      .innerJoin(treatmentPlans, eq(treatmentPlans.id, treatmentPlanItems.planId))
      .where(eq(treatmentPlanItems.id, itemId))
      .for("update");
    if (!item) throw new UserError("Plan item not found.");
    await requireOpenRecord(tx, actor, item.patientId);
    if (item.planStatus === "completed" || item.planStatus === "cancelled") throw new UserError("This plan is closed.");
    if (cancelled && item.status !== "planned") throw new UserError("Only a procedure that has not started can be cancelled.");
    if (!cancelled && (item.status !== "cancelled" || item.recordId)) throw new UserError("Only a cancelled procedure can be restored.");
    await tx.update(treatmentPlanItems).set({ status: cancelled ? "cancelled" : "planned" }).where(eq(treatmentPlanItems.id, itemId));
    await refreshPlanStatus(tx, item.planId);
    await audit(tx, actor, {
      action: cancelled ? "plan.item_cancel" : "plan.item_restore",
      entityType: "treatment_plan",
      entityId: item.planId,
      patientId: item.patientId,
      summary: `${cancelled ? "Cancelled" : "Restored"} "${item.description}" in treatment plan "${item.title}"`,
    });
  });
}

/** Links a procedure to the treatment that carried it out. */
export async function linkPlanItem(tx: Transaction, itemId: string, recordId: string, recordStatus: "completed" | "in_progress") {
  await tx
    .update(treatmentPlanItems)
    .set({ status: recordStatus === "completed" ? "completed" : "in_progress", treatmentRecordId: recordId })
    .where(eq(treatmentPlanItems.id, itemId));
}

/**
 * Keeps a plan's status in step with its procedures: treatment starting moves an open plan to
 * "in progress"; once no procedure is left to do, the plan is completed.
 */
export async function refreshPlanStatus(tx: Transaction, planId: string) {
  const [plan] = await tx.select().from(treatmentPlans).where(eq(treatmentPlans.id, planId)).for("update");
  if (!plan || plan.status === "completed" || plan.status === "cancelled") return;
  const items = await tx.select({ status: treatmentPlanItems.status }).from(treatmentPlanItems).where(eq(treatmentPlanItems.planId, planId));
  const open = items.some((i) => i.status === "planned" || i.status === "in_progress");
  const started = items.some((i) => i.status === "in_progress" || i.status === "completed");
  const now = new Date();
  if (!open && items.some((i) => i.status === "completed")) {
    await tx.update(treatmentPlans).set({ status: "completed", completedAt: now, acceptedAt: plan.acceptedAt ?? now }).where(eq(treatmentPlans.id, planId));
  } else if (started && (plan.status === "proposed" || plan.status === "accepted")) {
    await tx.update(treatmentPlans).set({ status: "in_progress", acceptedAt: plan.acceptedAt ?? now }).where(eq(treatmentPlans.id, planId));
  }
}

/* ------------------------------------------------------------------- reads */

export async function listPatientPlans(patientId: string) {
  const plans = await db
    .select({
      id: treatmentPlans.id,
      title: treatmentPlans.title,
      status: treatmentPlans.status,
      notes: treatmentPlans.notes,
      dentistId: treatmentPlans.dentistId,
      dentistName: staff.fullName,
      acceptedAt: treatmentPlans.acceptedAt,
      completedAt: treatmentPlans.completedAt,
      createdAt: treatmentPlans.createdAt,
    })
    .from(treatmentPlans)
    .leftJoin(staff, eq(staff.id, treatmentPlans.dentistId))
    .where(eq(treatmentPlans.patientId, patientId))
    .orderBy(desc(treatmentPlans.createdAt));
  if (!plans.length) return [];
  const items = await db
    .select({
      id: treatmentPlanItems.id,
      planId: treatmentPlanItems.planId,
      treatmentId: treatmentPlanItems.treatmentId,
      description: treatmentPlanItems.description,
      toothNumbers: treatmentPlanItems.toothNumbers,
      estimatedCost: treatmentPlanItems.estimatedCost,
      status: treatmentPlanItems.status,
      phase: treatmentPlanItems.phase,
      recordId: treatmentPlanItems.treatmentRecordId,
      performedOn: treatmentRecords.performedOn,
    })
    .from(treatmentPlanItems)
    .leftJoin(treatmentRecords, eq(treatmentRecords.id, treatmentPlanItems.treatmentRecordId))
    .where(inArray(treatmentPlanItems.planId, plans.map((p) => p.id)))
    .orderBy(asc(treatmentPlanItems.phase), asc(treatmentPlanItems.sortOrder));
  return plans.map((plan) => {
    const planItems = items.filter((i) => i.planId === plan.id);
    const active = planItems.filter((i) => i.status !== "cancelled");
    return {
      ...plan,
      items: planItems,
      estimate: toDb(planTotal(active)),
      progress: { done: active.filter((i) => i.status === "completed").length, total: active.length },
    };
  });
}

export type PatientPlan = Awaited<ReturnType<typeof listPatientPlans>>[number];

/** Procedures still to be done under the patient's open plans, for linking when recording treatment. */
export async function listOpenPlanItems(patientId: string) {
  return db
    .select({
      id: treatmentPlanItems.id,
      planTitle: treatmentPlans.title,
      treatmentId: treatmentPlanItems.treatmentId,
      description: treatmentPlanItems.description,
      toothNumbers: treatmentPlanItems.toothNumbers,
      estimatedCost: treatmentPlanItems.estimatedCost,
      status: treatmentPlanItems.status,
      phase: treatmentPlanItems.phase,
    })
    .from(treatmentPlanItems)
    .innerJoin(treatmentPlans, eq(treatmentPlans.id, treatmentPlanItems.planId))
    .where(
      and(
        eq(treatmentPlans.patientId, patientId),
        inArray(treatmentPlans.status, ["proposed", "accepted", "in_progress"]),
        inArray(treatmentPlanItems.status, ["planned", "in_progress"]),
        isNull(treatmentPlanItems.treatmentRecordId),
      ),
    )
    .orderBy(asc(treatmentPlans.createdAt), asc(treatmentPlanItems.phase), asc(treatmentPlanItems.sortOrder));
}

export type OpenPlanItem = Awaited<ReturnType<typeof listOpenPlanItems>>[number];
