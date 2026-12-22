import { and, desc, eq, gte, inArray, lte, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db, type Transaction } from "@/lib/db";
import { appointments, invoiceItems, invoices, patients, staff, treatmentPlanItems, treatmentPlans, treatmentRecords, treatments, visits } from "@/lib/db/schema";
import { UserError } from "@/lib/action-result";
import { PAYMENT_METHODS } from "@/lib/billing";
import { formatDate, today as todayIn } from "@/lib/dates";
import { money, toDb } from "@/lib/money";
import { formatTeeth, isTooth, sortTeeth, SURFACES } from "@/lib/teeth";
import { amount, optionalAmount, optionalDiscountKind, optionalText, optionalUuid, refineLineDiscount, requiredDate, uuid } from "@/lib/validation";
import { applyAppointmentStatus } from "./appointments";
import { audit, type Actor } from "./audit";
import { insertInvoice, insertPayment, normalizeDiscount } from "./billing";
import { applyChartChange, describeChartChange } from "./dental-chart";
import { followUpDetailsSchema, insertFollowUp } from "./followups";
import { fitLabWork } from "./lab";
import { requireActivePatient, welcomeBack } from "./patients";
import { isOpenTo, requireOpenRecord, type RecordActor, type RecordReader } from "./record-access";
import { requireDentist } from "./staff";
import { hasWords, identifiesPatient } from "./matching";
import type { ClinicSettings } from "./settings";
import { claimSubmission } from "./submissions";
import { linkPlanItem, refreshPlanStatus } from "./treatment-plans";

/* ------------------------------------------------------------- validation */

export const procedureSchema = z
  .object({
    treatmentId: uuid("Select a treatment"),
    planItemId: optionalUuid(),
    teeth: z.array(z.string().refine(isTooth, "Unknown tooth")).max(32),
    surfaces: z.array(z.enum(SURFACES)).max(SURFACES.length),
    status: z.enum(["completed", "in_progress"]),
    observations: optionalText(2000),
    procedureNotes: optionalText(4000),
    materials: optionalText(1000),
    quantity: z.coerce.number().int("Enter a whole number").min(1, "At least 1").max(99, "At most 99"),
    unitPrice: amount("Enter the price"),
    discountKind: optionalDiscountKind(),
    discountValue: optionalAmount(),
  })
  .superRefine(refineLineDiscount);

const billingSchema = z.object({
  invoiceDiscountKind: optionalDiscountKind(),
  invoiceDiscountValue: optionalAmount(),
  discountReason: optionalText(300),
  discountAuthorizedById: optionalUuid(),
  amountReceived: optionalAmount(),
  paymentMethod: z.enum(PAYMENT_METHODS),
  paymentReference: optionalText(100),
  notes: optionalText(1000),
});

export const recordSchema = z.object({
  patientId: uuid(),
  visitId: optionalUuid(),
  dentistId: uuid("Select the dentist"),
  performedOn: requiredDate(),
  reason: optionalText(500),
  findings: optionalText(4000),
  diagnosis: optionalText(2000),
  procedures: z.array(procedureSchema).min(1, "Add at least one procedure").max(20, "At most 20 procedures"),
  billing: billingSchema.nullable(),
  followUp: followUpDetailsSchema.nullable(),
  /** Lab orders whose work was fitted at this visit. */
  fittedLabOrders: z.array(uuid()).max(20).default([]),
  completeVisit: z.boolean(),
});

export type RecordInput = z.infer<typeof recordSchema>;
export type RecordFormInput = z.input<typeof recordSchema>;

/* ------------------------------------------------------------------ writes */

/** The visit treatment is recorded against: the given one, today's open visit, or a new visit. */
async function resolveVisit(tx: Transaction, actor: Actor, input: RecordInput, clinicToday: string, patientLabel: string) {
  if (input.visitId) {
    const [visit] = await tx.select().from(visits).where(eq(visits.id, input.visitId)).for("update");
    if (!visit || visit.patientId !== input.patientId) throw new UserError("The visit was not found for this patient.");
    return visit;
  }
  const [open] = await tx
    .select()
    .from(visits)
    .where(and(eq(visits.patientId, input.patientId), eq(visits.visitDate, input.performedOn), eq(visits.status, "in_progress")))
    .orderBy(desc(visits.createdAt))
    .limit(1)
    .for("update");
  if (open) return open;
  const [created] = await tx
    .insert(visits)
    .values({
      patientId: input.patientId,
      dentistId: input.dentistId,
      visitDate: input.performedOn,
      checkInAt: input.performedOn === clinicToday ? new Date() : null,
      reason: input.reason,
      createdById: actor.id,
    })
    .returning();
  await audit(tx, actor, {
    action: "visit.create",
    entityType: "visit",
    entityId: created.id,
    patientId: input.patientId,
    summary: `Opened a visit for ${patientLabel} on ${formatDate(input.performedOn)}`,
  });
  await welcomeBack(tx, actor, input.patientId);
  return created;
}

/**
 * Records a visit's treatment in one transaction: the treatment records, dental chart changes,
 * treatment-plan progress, the lab work fitted, the invoice (with any authorised discounts) and payment
 * received, a follow-up, and checking the patient out. Either everything is saved or nothing is.
 */
export async function recordTreatment(actor: RecordActor, input: RecordInput, settings: ClinicSettings, submissionId: string): Promise<{ visitId: string; invoiceId: string | null }> {
  const clinicToday = todayIn(settings.timezone);
  if (input.performedOn > clinicToday) throw new UserError("The treatment date cannot be in the future.", "performedOn");
  if (input.followUp && input.followUp.dueDate < clinicToday) throw new UserError("The follow-up date must be today or later.", "followUp.dueDate");

  return db.transaction(async (tx) => {
    await claimSubmission(tx, submissionId);
    const patient = await requireActivePatient(tx, input.patientId);
    await requireOpenRecord(tx, actor, input.patientId);
    const patientLabel = `${patient.name} (${patient.code})`;
    await requireDentist(tx, input.dentistId);
    const visit = await resolveVisit(tx, actor, input, clinicToday, patientLabel);

    const catalogue = await tx
      .select()
      .from(treatments)
      .where(inArray(treatments.id, [...new Set(input.procedures.map((p) => p.treatmentId))]));
    const treatmentById = new Map(catalogue.map((t) => [t.id, t]));
    input.procedures.forEach((p, i) => {
      const treatment = treatmentById.get(p.treatmentId);
      if (!treatment) throw new UserError(`Procedure ${i + 1}: the selected treatment no longer exists.`, `procedures.${i}.treatmentId`);
      if (treatment.requiresTooth && p.teeth.length === 0) throw new UserError(`Select the tooth for ${treatment.name} (procedure ${i + 1}).`, `procedures.${i}.teeth`);
    });

    const planItemIds = input.procedures.map((p) => p.planItemId).filter((id): id is string => !!id);
    if (new Set(planItemIds).size !== planItemIds.length) throw new UserError("Each plan procedure can be linked to one treatment only.");
    const planItems = planItemIds.length
      ? await tx
          .select({ id: treatmentPlanItems.id, planId: treatmentPlanItems.planId, status: treatmentPlanItems.status, recordId: treatmentPlanItems.treatmentRecordId, patientId: treatmentPlans.patientId, planStatus: treatmentPlans.status })
          .from(treatmentPlanItems)
          .innerJoin(treatmentPlans, eq(treatmentPlans.id, treatmentPlanItems.planId))
          .where(inArray(treatmentPlanItems.id, planItemIds))
          .for("update")
      : [];
    for (const id of planItemIds) {
      const item = planItems.find((p) => p.id === id);
      const linkable =
        item &&
        item.patientId === input.patientId &&
        !item.recordId &&
        (item.status === "planned" || item.status === "in_progress") &&
        item.planStatus !== "completed" &&
        item.planStatus !== "cancelled";
      if (!linkable) throw new UserError("A linked treatment-plan procedure is no longer open. Reload the page and try again.");
    }

    const records: { id: string; treatment: typeof treatments.$inferSelect; procedure: RecordInput["procedures"][number] }[] = [];
    for (const procedure of input.procedures) {
      const treatment = treatmentById.get(procedure.treatmentId)!;
      const teeth = sortTeeth(procedure.teeth);
      const [record] = await tx
        .insert(treatmentRecords)
        .values({
          patientId: input.patientId,
          visitId: visit.id,
          dentistId: input.dentistId,
          treatmentId: treatment.id,
          planItemId: procedure.planItemId,
          performedOn: visit.visitDate,
          treatmentName: treatment.name,
          toothNumbers: teeth,
          clinicalObservations: procedure.observations,
          procedureNotes: procedure.procedureNotes,
          materialsUsed: procedure.materials,
          cost: toDb(money(procedure.unitPrice).times(procedure.quantity)),
          status: procedure.status,
          followUpDate: input.followUp?.dueDate ?? null,
          createdById: actor.id,
        })
        .returning({ id: treatmentRecords.id });
      records.push({ id: record.id, treatment, procedure });

      const chartChanges: string[] = [];
      if (procedure.status === "completed" && treatment.chartCondition) {
        for (const tooth of teeth) {
          const { previous, surfaces } = await applyChartChange(tx, actor, {
            patientId: input.patientId,
            tooth,
            condition: treatment.chartCondition,
            surfaces: procedure.surfaces,
            notes: treatment.name,
            treatmentRecordId: record.id,
            mergeSurfaces: true,
          });
          chartChanges.push(describeChartChange(tooth, previous, treatment.chartCondition, surfaces));
        }
      }
      if (procedure.planItemId) await linkPlanItem(tx, procedure.planItemId, record.id, procedure.status);
      await audit(tx, actor, {
        action: "treatment.record",
        entityType: "treatment_record",
        entityId: record.id,
        patientId: input.patientId,
        summary:
          `Recorded ${treatment.name}${teeth.length ? ` on tooth ${formatTeeth(teeth, "FDI")}` : ""} (${procedure.status === "completed" ? "completed" : "in progress"}) for ${patientLabel}` +
          (chartChanges.length ? `; chart ${chartChanges.join("; ")}` : ""),
      });
    }
    for (const planId of new Set(planItems.map((p) => p.planId))) await refreshPlanStatus(tx, planId);
    for (const orderId of input.fittedLabOrders) await fitLabWork(tx, actor, orderId, visit.visitDate, input.patientId);

    await tx
      .update(visits)
      .set({
        dentistId: input.dentistId,
        reason: input.reason ?? visit.reason,
        clinicalFindings: input.findings,
        diagnosis: input.diagnosis,
        nextVisitDate: input.followUp?.dueDate ?? visit.nextVisitDate,
        nextVisitNotes: input.followUp?.reason ?? visit.nextVisitNotes,
      })
      .where(eq(visits.id, visit.id));
    if (visit.appointmentId) {
      const [appt] = await tx.select({ status: appointments.status }).from(appointments).where(eq(appointments.id, visit.appointmentId));
      if (input.completeVisit && (appt.status === "arrived" || appt.status === "in_treatment")) {
        await applyAppointmentStatus(tx, actor, visit.appointmentId, "completed", settings, null);
      } else if (!input.completeVisit && appt.status === "arrived") {
        await applyAppointmentStatus(tx, actor, visit.appointmentId, "in_treatment", settings, null);
      }
    }
    if (input.completeVisit || visit.visitDate < clinicToday) {
      await tx
        .update(visits)
        .set({ status: "completed", checkOutAt: visit.visitDate === clinicToday ? new Date() : null })
        .where(and(eq(visits.id, visit.id), eq(visits.status, "in_progress")));
    }

    let invoiceId: string | null = null;
    if (input.billing) {
      const billing = input.billing;
      const invoice = await insertInvoice(
        tx,
        actor,
        {
          patientId: input.patientId,
          visitId: visit.id,
          dentistId: input.dentistId,
          issueDate: visit.visitDate,
          dueDate: null,
          notes: billing.notes,
          lines: records.map((r) => ({
            treatmentId: r.treatment.id,
            treatmentRecordId: r.id,
            description: r.treatment.name,
            toothNumbers: sortTeeth(r.procedure.teeth),
            quantity: r.procedure.quantity,
            unitPrice: r.procedure.unitPrice,
            discount: normalizeDiscount(r.procedure.discountKind, r.procedure.discountValue),
          })),
          invoiceDiscount: normalizeDiscount(billing.invoiceDiscountKind, billing.invoiceDiscountValue),
          discountReason: billing.discountReason,
          discountAuthorizedById: billing.discountAuthorizedById,
        },
        settings,
      );
      invoiceId = invoice.id;
      if (billing.amountReceived && money(billing.amountReceived).greaterThan(0)) {
        await insertPayment(
          tx,
          actor,
          { invoiceId: invoice.id, amount: billing.amountReceived, method: billing.paymentMethod, reference: billing.paymentReference, paidAt: new Date(), notes: null },
          settings,
        );
      }
    }

    if (input.followUp) {
      await insertFollowUp(
        tx,
        actor,
        {
          patientId: input.patientId,
          treatmentRecordId: records[0].id,
          treatmentId: records[0].treatment.id,
          dentistId: input.dentistId,
          dueDate: input.followUp.dueDate,
          reason: input.followUp.reason,
          priority: input.followUp.priority,
          notes: input.followUp.notes,
        },
        patientLabel,
      );
    }
    return { visitId: visit.id, invoiceId };
  });
}

/** Completes a multi-visit treatment recorded as "in progress": updates the chart and the plan. */
export async function completeTreatmentRecord(actor: RecordActor, recordId: string): Promise<{ patientId: string }> {
  return db.transaction(async (tx) => {
    const [record] = await tx.select().from(treatmentRecords).where(eq(treatmentRecords.id, recordId)).for("update");
    if (!record) throw new UserError("Treatment record not found.");
    if (record.status !== "in_progress") throw new UserError("This treatment is already completed.");
    const patient = await requireActivePatient(tx, record.patientId);
    await requireOpenRecord(tx, actor, record.patientId);
    await tx.update(treatmentRecords).set({ status: "completed" }).where(eq(treatmentRecords.id, recordId));
    const chartChanges: string[] = [];
    if (record.treatmentId) {
      const [treatment] = await tx.select({ chartCondition: treatments.chartCondition }).from(treatments).where(eq(treatments.id, record.treatmentId));
      if (treatment?.chartCondition) {
        for (const tooth of record.toothNumbers) {
          const { previous, surfaces } = await applyChartChange(tx, actor, {
            patientId: record.patientId,
            tooth,
            condition: treatment.chartCondition,
            surfaces: [],
            notes: record.treatmentName,
            treatmentRecordId: record.id,
            mergeSurfaces: true,
          });
          chartChanges.push(describeChartChange(tooth, previous, treatment.chartCondition, surfaces));
        }
      }
    }
    if (record.planItemId) {
      await linkPlanItem(tx, record.planItemId, record.id, "completed");
      const [item] = await tx.select({ planId: treatmentPlanItems.planId }).from(treatmentPlanItems).where(eq(treatmentPlanItems.id, record.planItemId));
      if (item) await refreshPlanStatus(tx, item.planId);
    }
    await audit(tx, actor, {
      action: "treatment.complete",
      entityType: "treatment_record",
      entityId: record.id,
      patientId: record.patientId,
      summary: `Marked ${record.treatmentName} as completed for ${patient.name} (${patient.code})${chartChanges.length ? `; chart ${chartChanges.join("; ")}` : ""}`,
    });
    return { patientId: record.patientId };
  });
}

/* ------------------------------------------------------------------- reads */

/** Non-void invoice that billed a treatment record, if any. */
const recordInvoice = sql<{ id: string; number: string; status: string } | null>`(
  select json_build_object('id', i.id, 'number', i.invoice_number, 'status', i.status)
  from ${invoiceItems} ii join ${invoices} i on i.id = ii.invoice_id
  where ii.treatment_record_id = ${treatmentRecords.id} and i.status <> 'void'
  limit 1)`;

/** A charged treatment that is on no valid invoice yet. */
export const awaitingInvoice = sql`(${treatmentRecords.cost} > 0 and not exists (
  select 1 from ${invoiceItems} ii join ${invoices} i on i.id = ii.invoice_id where ii.treatment_record_id = ${treatmentRecords.id} and i.status <> 'void'))`;

export type TreatmentRecordFilters = {
  q?: string;
  from?: string;
  to?: string;
  dentistId?: string;
  treatmentId?: string;
  status?: "completed" | "in_progress";
  /** Only treatments still to be invoiced. */
  awaitingInvoice: boolean;
  page: number;
};

export const RECORDS_PAGE_SIZE = 50;

/** The treatments of the patients whose records the reader may open. */
export async function listTreatmentRecords(filters: TreatmentRecordFilters, reader: RecordReader) {
  const conditions: (SQL | undefined)[] = [isOpenTo(reader, treatmentRecords.patientId)];
  if (filters.q) conditions.push(or(identifiesPatient(filters.q), hasWords(treatmentRecords.treatmentName, filters.q))!);
  if (filters.from) conditions.push(gte(treatmentRecords.performedOn, filters.from));
  if (filters.to) conditions.push(lte(treatmentRecords.performedOn, filters.to));
  if (filters.dentistId) conditions.push(eq(treatmentRecords.dentistId, filters.dentistId));
  if (filters.treatmentId) conditions.push(eq(treatmentRecords.treatmentId, filters.treatmentId));
  if (filters.status) conditions.push(eq(treatmentRecords.status, filters.status));
  if (filters.awaitingInvoice) conditions.push(awaitingInvoice);
  const where = and(...conditions);
  const [rows, [summary]] = await Promise.all([
    db
      .select({
        id: treatmentRecords.id,
        performedOn: treatmentRecords.performedOn,
        treatmentName: treatmentRecords.treatmentName,
        toothNumbers: treatmentRecords.toothNumbers,
        status: treatmentRecords.status,
        cost: treatmentRecords.cost,
        patientId: patients.id,
        patientName: patients.fullName,
        patientCode: patients.patientCode,
        dentistName: staff.fullName,
        invoice: recordInvoice,
      })
      .from(treatmentRecords)
      .innerJoin(patients, eq(patients.id, treatmentRecords.patientId))
      .innerJoin(staff, eq(staff.id, treatmentRecords.dentistId))
      .where(where)
      .orderBy(desc(treatmentRecords.performedOn), desc(treatmentRecords.createdAt))
      .limit(RECORDS_PAGE_SIZE)
      .offset((filters.page - 1) * RECORDS_PAGE_SIZE),
    db
      .select({
        total: sql<number>`count(*)::int`,
        completed: sql<number>`count(*) filter (where ${treatmentRecords.status} = 'completed')::int`,
        inProgress: sql<number>`count(*) filter (where ${treatmentRecords.status} = 'in_progress')::int`,
        value: sql<string>`coalesce(sum(${treatmentRecords.cost}), 0)`,
        patients: sql<number>`count(distinct ${treatmentRecords.patientId})::int`,
      })
      .from(treatmentRecords)
      .innerJoin(patients, eq(patients.id, treatmentRecords.patientId))
      .where(where),
  ]);
  return { rows, summary };
}

export async function listPatientVisits(patientId: string) {
  const rows = await db
    .select({
      id: visits.id,
      visitDate: visits.visitDate,
      status: visits.status,
      reason: visits.reason,
      clinicalFindings: visits.clinicalFindings,
      diagnosis: visits.diagnosis,
      notes: visits.notes,
      nextVisitDate: visits.nextVisitDate,
      nextVisitNotes: visits.nextVisitNotes,
      checkInAt: visits.checkInAt,
      checkOutAt: visits.checkOutAt,
      appointmentId: visits.appointmentId,
      appointmentStartsAt: appointments.startsAt,
      dentistName: staff.fullName,
    })
    .from(visits)
    .leftJoin(staff, eq(staff.id, visits.dentistId))
    .leftJoin(appointments, eq(appointments.id, visits.appointmentId))
    .where(eq(visits.patientId, patientId))
    .orderBy(desc(visits.visitDate), desc(visits.createdAt))
    .limit(200);
  if (!rows.length) return [];
  const ids = rows.map((v) => v.id);
  const [records, visitInvoices] = await Promise.all([
    db
      .select({
        id: treatmentRecords.id,
        visitId: treatmentRecords.visitId,
        treatmentName: treatmentRecords.treatmentName,
        toothNumbers: treatmentRecords.toothNumbers,
        status: treatmentRecords.status,
        cost: treatmentRecords.cost,
        clinicalObservations: treatmentRecords.clinicalObservations,
        procedureNotes: treatmentRecords.procedureNotes,
        materialsUsed: treatmentRecords.materialsUsed,
        dentistName: staff.fullName,
        invoice: recordInvoice,
      })
      .from(treatmentRecords)
      .innerJoin(staff, eq(staff.id, treatmentRecords.dentistId))
      .where(inArray(treatmentRecords.visitId, ids))
      .orderBy(treatmentRecords.createdAt),
    db
      .select({ id: invoices.id, visitId: invoices.visitId, invoiceNumber: invoices.invoiceNumber, status: invoices.status, total: invoices.total, balance: invoices.balance })
      .from(invoices)
      .where(inArray(invoices.visitId, ids))
      .orderBy(invoices.createdAt),
  ]);
  return rows.map((visit) => ({
    ...visit,
    records: records.filter((r) => r.visitId === visit.id),
    invoices: visitInvoices.filter((i) => i.visitId === visit.id),
  }));
}

export type PatientVisit = Awaited<ReturnType<typeof listPatientVisits>>[number];

/** The visit a treatment form records against, with its appointment's state. */
export async function getVisitForRecording(visitId: string) {
  const [row] = await db
    .select({
      id: visits.id,
      patientId: visits.patientId,
      visitDate: visits.visitDate,
      status: visits.status,
      dentistId: visits.dentistId,
      reason: visits.reason,
      clinicalFindings: visits.clinicalFindings,
      diagnosis: visits.diagnosis,
      appointmentId: visits.appointmentId,
      appointmentStatus: appointments.status,
      appointmentStartsAt: appointments.startsAt,
    })
    .from(visits)
    .leftJoin(appointments, eq(appointments.id, visits.appointmentId))
    .where(eq(visits.id, visitId));
  return row ?? null;
}

export type RecordingVisit = NonNullable<Awaited<ReturnType<typeof getVisitForRecording>>>;
