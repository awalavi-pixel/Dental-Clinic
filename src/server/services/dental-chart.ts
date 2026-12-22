import { and, desc, eq, gte, lte, ne, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db, type Transaction } from "@/lib/db";
import { dentalChartHistory, dentalCharts, patients, staff, treatmentRecords } from "@/lib/db/schema";
import { UserError } from "@/lib/action-result";
import { toothConditionMeta } from "@/lib/labels";
import { formatSurfaces, isTooth, SURFACE_CONDITIONS, SURFACES, TOOTH_CONDITIONS, type ToothConditionValue } from "@/lib/teeth";
import { optionalText } from "@/lib/validation";
import { audit, type Actor } from "./audit";
import { requireActivePatient } from "./patients";
import { isOpenTo, requireOpenRecord, type RecordActor, type RecordReader } from "./record-access";
import { identifiesPatient } from "./matching";
import type { ClinicSettings } from "./settings";
import { planForTooth, toothPlanSchema } from "./treatment-plans";

export type ChartChange = {
  patientId: string;
  tooth: string;
  condition: ToothConditionValue;
  surfaces: string[];
  notes: string | null;
  treatmentRecordId: string | null;
  /** Treatments add surfaces to an existing condition of the same kind; manual edits replace them. */
  mergeSurfaces: boolean;
};

/**
 * Appends the change to the tooth's history (which can never be edited or deleted) and updates the
 * tooth's current state. Returns the condition it replaced.
 */
export async function applyChartChange(tx: Transaction, actor: Actor, change: ChartChange): Promise<{ previous: ToothConditionValue | null; surfaces: string[] }> {
  if (!isTooth(change.tooth)) throw new UserError(`Unknown tooth ${change.tooth}.`);
  const [current] = await tx
    .select({ condition: dentalCharts.condition, surfaces: dentalCharts.surfaces })
    .from(dentalCharts)
    .where(and(eq(dentalCharts.patientId, change.patientId), eq(dentalCharts.tooth, change.tooth)))
    .for("update");
  let surfaces: string[] = [];
  if (SURFACE_CONDITIONS.includes(change.condition)) {
    const kept = change.mergeSurfaces && current?.condition === change.condition ? current.surfaces : [];
    surfaces = SURFACES.filter((s) => change.surfaces.includes(s) || kept.includes(s));
  }
  await tx.insert(dentalChartHistory).values({
    patientId: change.patientId,
    tooth: change.tooth,
    condition: change.condition,
    previousCondition: current?.condition ?? null,
    surfaces,
    notes: change.notes,
    treatmentRecordId: change.treatmentRecordId,
    recordedById: actor.id,
  });
  await tx
    .insert(dentalCharts)
    .values({ patientId: change.patientId, tooth: change.tooth, condition: change.condition, surfaces, notes: change.notes, updatedById: actor.id })
    .onConflictDoUpdate({
      target: [dentalCharts.patientId, dentalCharts.tooth],
      set: { condition: change.condition, surfaces, notes: change.notes, updatedById: actor.id, updatedAt: new Date() },
    });
  return { previous: current?.condition ?? null, surfaces };
}

export function describeChartChange(tooth: string, previous: string | null, condition: string, surfaces: string[]): string {
  const label = (c: string | null) => (c ? (toothConditionMeta[c]?.label ?? c) : "Not recorded");
  const s = formatSurfaces(surfaces);
  return `tooth ${tooth}: ${label(previous)} → ${label(condition)}${s ? ` (${s})` : ""}`;
}

const findingSchema = z.object({
  condition: z.enum(TOOTH_CONDITIONS, { message: "Select a condition" }),
  surfaces: z.array(z.enum(SURFACES)).max(SURFACES.length),
  notes: optionalText(500),
});

export const toothUpdateSchema = z
  .object({
    tooth: z.string().refine(isTooth, "Select a tooth"),
    /** Null when the condition stays as it is. */
    finding: findingSchema.nullable(),
    planned: toothPlanSchema.nullable(),
  })
  .refine((update) => update.finding || update.planned, { message: "Change the condition, add a note or plan a treatment", path: ["finding", "condition"] });

export type ToothUpdate = z.input<typeof toothUpdateSchema>;

/** What a dentist notes about one tooth: an examination finding or correction, and the treatment it needs. */
export async function updateTooth(actor: RecordActor, patientId: string, { tooth, finding, planned }: z.infer<typeof toothUpdateSchema>, settings: ClinicSettings): Promise<void> {
  await db.transaction(async (tx) => {
    const patient = await requireActivePatient(tx, patientId);
    await requireOpenRecord(tx, actor, patientId);
    if (finding) {
      const { previous, surfaces } = await applyChartChange(tx, actor, { patientId, tooth, ...finding, treatmentRecordId: null, mergeSurfaces: false });
      await audit(tx, actor, {
        action: "chart.update",
        entityType: "dental_chart",
        entityId: patientId,
        patientId,
        summary: `Updated the dental chart of ${patient.name} (${patient.code}) — ${describeChartChange(tooth, previous, finding.condition, surfaces)}`,
      });
    }
    if (planned) await planForTooth(tx, actor, { id: patientId, ...patient }, tooth, planned, settings);
  });
}

/* ------------------------------------------------------------------- reads */

export async function getChart(patientId: string) {
  return db
    .select({ tooth: dentalCharts.tooth, condition: dentalCharts.condition, surfaces: dentalCharts.surfaces, notes: dentalCharts.notes, updatedAt: dentalCharts.updatedAt })
    .from(dentalCharts)
    .where(eq(dentalCharts.patientId, patientId));
}

export type ChartEntry = Awaited<ReturnType<typeof getChart>>[number];

export async function getChartHistory(patientId: string) {
  return db
    .select({
      id: dentalChartHistory.id,
      tooth: dentalChartHistory.tooth,
      condition: dentalChartHistory.condition,
      previousCondition: dentalChartHistory.previousCondition,
      surfaces: dentalChartHistory.surfaces,
      notes: dentalChartHistory.notes,
      recordedAt: dentalChartHistory.recordedAt,
      recordedBy: staff.fullName,
      treatmentName: treatmentRecords.treatmentName,
    })
    .from(dentalChartHistory)
    .leftJoin(staff, eq(staff.id, dentalChartHistory.recordedById))
    .leftJoin(treatmentRecords, eq(treatmentRecords.id, dentalChartHistory.treatmentRecordId))
    .where(eq(dentalChartHistory.patientId, patientId))
    .orderBy(desc(dentalChartHistory.recordedAt))
    .limit(500);
}

export type ChartHistoryEntry = Awaited<ReturnType<typeof getChartHistory>>[number];

/** Treatment carried out on single teeth, newest first. */
export async function listToothTreatments(patientId: string) {
  return db
    .select({
      id: treatmentRecords.id,
      name: treatmentRecords.treatmentName,
      toothNumbers: treatmentRecords.toothNumbers,
      status: treatmentRecords.status,
      performedOn: treatmentRecords.performedOn,
      dentistName: staff.fullName,
    })
    .from(treatmentRecords)
    .innerJoin(staff, eq(staff.id, treatmentRecords.dentistId))
    .where(and(eq(treatmentRecords.patientId, patientId), ne(treatmentRecords.toothNumbers, [])))
    .orderBy(desc(treatmentRecords.performedOn), desc(treatmentRecords.createdAt));
}

export type ToothTreatment = Awaited<ReturnType<typeof listToothTreatments>>[number];

export type ChartChangeFilters = { q?: string; from?: string; to?: string; condition?: string; page: number };

export const CHART_CHANGES_PAGE_SIZE = 50;

/** Recent chart entries of the patients whose records the reader may open, for the Dental Records screen. */
export async function listChartChanges(filters: ChartChangeFilters, reader: RecordReader, timeZone: string) {
  const conditions: (SQL | undefined)[] = [isOpenTo(reader, dentalChartHistory.patientId)];
  if (filters.q) conditions.push(identifiesPatient(filters.q));
  if (filters.from) conditions.push(gte(sql`(${dentalChartHistory.recordedAt} at time zone ${timeZone})::date`, filters.from));
  if (filters.to) conditions.push(lte(sql`(${dentalChartHistory.recordedAt} at time zone ${timeZone})::date`, filters.to));
  if (filters.condition) conditions.push(sql`${dentalChartHistory.condition} = ${filters.condition}`);
  const where = and(...conditions);
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        id: dentalChartHistory.id,
        patientId: patients.id,
        patientName: patients.fullName,
        patientCode: patients.patientCode,
        tooth: dentalChartHistory.tooth,
        condition: dentalChartHistory.condition,
        previousCondition: dentalChartHistory.previousCondition,
        surfaces: dentalChartHistory.surfaces,
        notes: dentalChartHistory.notes,
        recordedAt: dentalChartHistory.recordedAt,
        recordedBy: staff.fullName,
        treatmentName: treatmentRecords.treatmentName,
      })
      .from(dentalChartHistory)
      .innerJoin(patients, eq(patients.id, dentalChartHistory.patientId))
      .leftJoin(staff, eq(staff.id, dentalChartHistory.recordedById))
      .leftJoin(treatmentRecords, eq(treatmentRecords.id, dentalChartHistory.treatmentRecordId))
      .where(where)
      .orderBy(desc(dentalChartHistory.recordedAt))
      .limit(CHART_CHANGES_PAGE_SIZE)
      .offset((filters.page - 1) * CHART_CHANGES_PAGE_SIZE),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(dentalChartHistory)
      .innerJoin(patients, eq(patients.id, dentalChartHistory.patientId))
      .where(where),
  ]);
  return { rows, total };
}
