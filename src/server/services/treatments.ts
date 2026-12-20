import { asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { treatmentRecords, treatments } from "@/lib/db/schema";
import { UserError } from "@/lib/action-result";
import { money, toDb } from "@/lib/money";
import { TOOTH_CONDITIONS } from "@/lib/teeth";
import { checkbox, optionalAmount, optionalText, requiredText } from "@/lib/validation";
import { audit, diff, type Actor } from "./audit";

export const TREATMENT_CATEGORIES = [
  "general",
  "preventive",
  "restorative",
  "endodontics",
  "cosmetic",
  "orthodontics",
  "prosthodontics",
  "surgery",
  "pediatric",
  "periodontics",
  "diagnostic",
  "other",
] as const;

const blankToNull = (v: unknown) => (v === "" || v == null ? null : v);

export const treatmentSchema = z.object({
  name: requiredText(120, "Enter the treatment name"),
  category: z.enum(TREATMENT_CATEGORIES, { message: "Select a category" }),
  description: optionalText(1000),
  standardPrice: optionalAmount(),
  durationMinutes: z.preprocess(blankToNull, z.coerce.number().int("Whole minutes").min(5, "At least 5 minutes").max(480, "At most 8 hours").nullable()),
  chartCondition: z.preprocess(blankToNull, z.enum(TOOTH_CONDITIONS).nullable()),
  requiresTooth: checkbox(),
  isActive: checkbox(),
  sortOrder: z.preprocess((v) => blankToNull(v) ?? 0, z.coerce.number().int().min(0).max(9999)),
});

export type TreatmentInput = z.infer<typeof treatmentSchema>;

function toRow(input: TreatmentInput) {
  return { ...input, standardPrice: input.standardPrice === null ? null : toDb(money(input.standardPrice)) };
}

export async function createTreatment(actor: Actor, input: TreatmentInput): Promise<void> {
  await db.transaction(async (tx) => {
    const [created] = await tx.insert(treatments).values(toRow(input)).returning({ id: treatments.id });
    await audit(tx, actor, { action: "treatment_catalogue.create", entityType: "treatment", entityId: created.id, summary: `Added "${input.name}" to the treatment catalogue` });
  });
}

/** Catalogue entries are never deleted (records refer to them); retiring one hides it from pickers. */
export async function updateTreatment(actor: Actor, id: string, input: TreatmentInput): Promise<void> {
  await db.transaction(async (tx) => {
    const [before] = await tx.select().from(treatments).where(eq(treatments.id, id)).for("update");
    if (!before) throw new UserError("Treatment not found.");
    const row = toRow(input);
    await tx.update(treatments).set(row).where(eq(treatments.id, id));
    const changes = diff(before, row);
    if (Object.keys(changes).length) {
      await audit(tx, actor, { action: "treatment_catalogue.update", entityType: "treatment", entityId: id, summary: `Updated "${input.name}" in the treatment catalogue`, changes });
    }
  });
}

/** The full catalogue with how often each treatment has been performed, for the catalogue screen. */
export async function listCatalogue() {
  return db
    .select({
      id: treatments.id,
      name: treatments.name,
      category: treatments.category,
      description: treatments.description,
      standardPrice: treatments.standardPrice,
      durationMinutes: treatments.durationMinutes,
      chartCondition: treatments.chartCondition,
      requiresTooth: treatments.requiresTooth,
      isActive: treatments.isActive,
      sortOrder: treatments.sortOrder,
      timesPerformed: sql<number>`(select count(*)::int from ${treatmentRecords} r where r.treatment_id = ${treatments.id})`,
      lastPerformed: sql<string | null>`(select max(r.performed_on) from ${treatmentRecords} r where r.treatment_id = ${treatments.id})`,
    })
    .from(treatments)
    .orderBy(asc(treatments.sortOrder), asc(treatments.name));
}

export type CatalogueEntry = Awaited<ReturnType<typeof listCatalogue>>[number];

/** Every catalogue treatment (active and retired), for filters over historical records. */
export async function listTreatmentOptions() {
  return db.select({ id: treatments.id, name: treatments.name }).from(treatments).orderBy(asc(treatments.sortOrder), asc(treatments.name));
}

/** Active catalogue entries for pickers (booking, recording treatment, invoices). */
export async function listActiveTreatments() {
  return db
    .select({
      id: treatments.id,
      name: treatments.name,
      category: treatments.category,
      standardPrice: treatments.standardPrice,
      durationMinutes: treatments.durationMinutes,
      chartCondition: treatments.chartCondition,
      requiresTooth: treatments.requiresTooth,
    })
    .from(treatments)
    .where(eq(treatments.isActive, true))
    .orderBy(asc(treatments.sortOrder), asc(treatments.name));
}

export type TreatmentOption = Awaited<ReturnType<typeof listActiveTreatments>>[number];
