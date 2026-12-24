import { desc, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { db, type DbOrTx, type Transaction } from "@/lib/db";
import { clinicLogo, clinicSettings, invoices, prescriptions, staff } from "@/lib/db/schema";
import { UserError } from "@/lib/action-result";
import { PAYMENT_METHODS } from "@/lib/billing";
import { minutesOfDay } from "@/lib/dates";
import { APPOINTMENT_DURATIONS } from "@/lib/labels";
import { STAFF_ALERT_KEYS } from "@/lib/notifications";
import { ALL_PERMISSIONS, CONFIGURABLE_ROLES, DEFAULT_ROLE_PERMISSIONS, PERMISSIONS, permissionsForRole, ROLE_LABELS, unmetNeed, type ConfigurableRole, type Permission } from "@/lib/permissions";
import { isEnglish, isPrintable, NOT_ENGLISH, NOT_PRINTABLE } from "@/lib/print-text";
import {
  CURRENCY_CODES,
  formatLeadTime,
  MESSAGE_TEMPLATES,
  NUMBER_PADDINGS,
  NUMBERED_RECORDS,
  PREFIX_PATTERN,
  REMINDER_CHANNELS,
  REMINDER_OFFSETS,
  SLOT_STEPS,
  unknownPlaceholders,
  type MessageTemplate,
  type NumberedRecord,
} from "@/lib/settings";
import { TOOTH_NOTATIONS } from "@/lib/teeth";
import { fillTemplate, formatList } from "@/lib/utils";
import { checkbox, listOf, optionalEmail, optionalHours, optionalText, phone, requiredText, requiredTime } from "@/lib/validation";
import { messagingStatus } from "../messaging";
import { audit, diff, type Actor } from "./audit";
import { planReminders } from "./reminders";

export type ClinicSettings = typeof clinicSettings.$inferSelect;

export async function loadSettings(conn: DbOrTx = db): Promise<ClinicSettings> {
  const [row] = await conn.select().from(clinicSettings).where(eq(clinicSettings.id, 1));
  if (!row) throw new Error("The clinic's settings are missing from the database. The app enters them when it starts.");
  return row;
}

/* ------------------------------------------------------------- validation */

// The letterhead (name, address) is in English; other text of the documents can be in Urdu too.
const english = (max: number) => requiredText(max).refine(isEnglish, NOT_ENGLISH);
const optionalEnglish = (max: number) => optionalText(max).refine((v) => v === null || isEnglish(v), NOT_ENGLISH);
const optionalPrinted = (max: number) => optionalText(max).refine((v) => v === null || isPrintable(v), NOT_PRINTABLE);

const optionalLink = () => optionalText(300).refine((v) => v === null || z.url({ protocol: /^https?$/ }).safeParse(v).success, "Enter the whole address, starting with https://");

const FACILITIES_MAX = 12;

export const profileSchema = z.object({
  name: english(80),
  tagline: optionalPrinted(120),
  address: english(200),
  city: optionalEnglish(80),
  country: optionalEnglish(80),
  phone: phone(),
  email: optionalEmail(),
  website: optionalText(200).refine((v) => v === null || /^(https?:\/\/)?([\w-]+\.)+[a-z]{2,}(\/\S*)?$/i.test(v), "Enter a web address, e.g. www.example.com"),
  privacyPolicyUrl: optionalLink(),
  termsUrl: optionalLink(),
  /** One per line. */
  facilities: z
    .string()
    .transform((text) => [...new Set(text.split("\n").map((line) => line.trim()).filter(Boolean))])
    .refine((lines) => lines.length <= FACILITIES_MAX, `At most ${FACILITIES_MAX} facilities`)
    .refine((lines) => lines.every((line) => line.length <= 80), "Keep each line under 80 characters"),
});

// The database keeps seconds; without them an unchanged time would look like a change.
const clinicTime = () => requiredTime().transform((time) => `${time.slice(0, 5)}:00`);

export const hoursSchema = z
  .object({
    openingTime: clinicTime(),
    closingTime: clinicTime(),
    workingDays: listOf(z.coerce.number().int().min(0).max(6))
      .refine((days) => days.length > 0, "Choose at least one working day")
      .transform((days) => days.sort((a, b) => a - b)),
    slotMinutes: z.coerce.number().refine((n) => SLOT_STEPS.includes(n), "Choose a step"),
    defaultAppointmentMinutes: z.coerce.number().refine((n) => APPOINTMENT_DURATIONS.includes(n), "Choose a length"),
    inactivePatientMonths: z.coerce.number({ message: "Enter a number of months" }).int("Enter whole months").min(1, "At least 1 month").max(60, "At most 60 months"),
  })
  .refine((v) => minutesOfDay(v.closingTime) > minutesOfDay(v.openingTime), { path: ["closingTime"], message: "Closing must be later than opening" });

const prefix = () => z.string().trim().regex(PREFIX_PATTERN, "Up to 12 letters, digits, hyphens or slashes, not ending with a digit");
const padding = () => z.coerce.number().refine((n) => NUMBER_PADDINGS.includes(n), "Choose a length");

export const billingSchema = z
  .object({
    currency: z.enum(CURRENCY_CODES, "Choose a currency"),
    enabledPaymentMethods: listOf(z.enum(PAYMENT_METHODS)).refine((methods) => methods.length > 0, "Choose at least one payment method"),
    patientIdPrefix: prefix(),
    patientIdPadding: padding(),
    invoicePrefix: prefix(),
    invoicePadding: padding(),
    receiptPrefix: prefix(),
    receiptPadding: padding(),
    prescriptionPrefix: prefix(),
    prescriptionPadding: padding(),
  })
  .superRefine((v, ctx) => {
    NUMBERED_RECORDS.forEach((record, i) => {
      const other = NUMBERED_RECORDS.slice(0, i).find((r) => v[r.prefix].toLowerCase() === v[record.prefix].toLowerCase());
      if (other) ctx.addIssue({ code: "custom", path: [record.prefix], message: `Already used for ${other.label === "Patient ID" ? "patient IDs" : `${other.label.toLowerCase()}s`}` });
    });
  });

export const documentsSchema = z.object({
  invoiceTerms: optionalPrinted(1000),
  invoiceFooter: optionalPrinted(120),
  prescriptionFooter: optionalPrinted(90),
  toothNumbering: z.enum(TOOTH_NOTATIONS),
});

export const remindersSchema = z
  .object({
    remindersEnabled: checkbox(),
    reminderChannel: z.enum(REMINDER_CHANNELS),
    reminderOffsetsMinutes: listOf(z.coerce.number().refine((n) => REMINDER_OFFSETS.includes(n))),
    otherReminderHours: optionalHours(0.5, 336),
  })
  .transform(({ otherReminderHours: other, reminderOffsetsMinutes: usual, ...values }) => {
    const offsets = new Set(other === null ? usual : [...usual, other * 60]);
    return { ...values, reminderOffsetsMinutes: [...offsets].sort((a, b) => b - a) };
  })
  .refine((v) => !v.remindersEnabled || v.reminderOffsetsMinutes.length > 0, { path: ["reminderOffsetsMinutes"], message: "Choose when reminders go out" });

const messageText = (template: MessageTemplate) =>
  requiredText(1000).superRefine((text, ctx) => {
    const unknown = unknownPlaceholders(text, template);
    if (unknown.length === 0) return;
    ctx.addIssue({ code: "custom", message: `This message has no ${formatList(unknown.map((name) => `{${name}}`))}. Use ${formatList(Object.keys(MESSAGE_TEMPLATES[template].placeholders).map((name) => `{${name}}`))}.` });
  });

export const templatesSchema = z.object({
  whatsappReminderTemplate: messageText("whatsappReminderTemplate"),
  whatsappFollowUpTemplate: messageText("whatsappFollowUpTemplate"),
  whatsappPaymentTemplate: messageText("whatsappPaymentTemplate"),
  whatsappLabTemplate: messageText("whatsappLabTemplate"),
  whatsappRecallTemplate: messageText("whatsappRecallTemplate").refine((text) => fillTemplate(text, { last_visit: null }) !== "", "Write {last_visit} in a sentence of its own, because that sentence is left out for someone who has no visit on record."),
});

export const alertsSchema = z.object({ staffAlerts: listOf(z.enum(STAFF_ALERT_KEYS)) });

export const sessionsSchema = z
  .object({
    sessionIdleMinutes: z.coerce.number({ message: "Enter a number of minutes" }).int("Enter whole minutes").min(5, "At least 5 minutes").max(480, "At most 480 minutes"),
    sessionMaxHours: z.coerce.number({ message: "Enter a number of hours" }).int("Enter whole hours").min(1, "At least 1 hour").max(24, "At most 24 hours"),
  })
  .refine((v) => v.sessionIdleMinutes <= v.sessionMaxHours * 60, { path: ["sessionIdleMinutes"], message: "Longer than the whole session" });

export const rolePermissionsSchema = z.object({
  role: z.enum(CONFIGURABLE_ROLES),
  permissions: z.array(z.enum(ALL_PERMISSIONS)).superRefine((list, ctx) => {
    const unmet = unmetNeed(list);
    if (unmet) ctx.addIssue({ code: "custom", message: `"${PERMISSIONS[unmet.permission]}" also needs "${PERMISSIONS[unmet.needs]}".` });
  }),
});

/* ----------------------------------------------------------------- writes */

type EditableSettings = Omit<typeof clinicSettings.$inferInsert, "id" | "updatedAt" | "updatedById" | "schedulerRanAt">;

/** Saves part of the settings inside the caller's transaction, records what changed and returns the settings as they are now. */
async function save(tx: Transaction, actor: Actor, summary: string, values: Partial<EditableSettings>): Promise<{ settings: ClinicSettings; changed: boolean }> {
  const [before] = await tx.select().from(clinicSettings).where(eq(clinicSettings.id, 1)).for("update");
  const changes = diff<Partial<EditableSettings>>(before, values);
  if (Object.keys(changes).length === 0) return { settings: before, changed: false };
  const [settings] = await tx.update(clinicSettings).set({ ...values, updatedById: actor.id }).where(eq(clinicSettings.id, 1)).returning();
  await audit(tx, actor, { action: "settings.update", entityType: "settings", summary, changes });
  return { settings, changed: true };
}

/** Saves part of the settings. `section` completes the audit entry: "Changed the clinic profile". */
export async function updateSettings(actor: Actor, section: string, values: Partial<EditableSettings>): Promise<void> {
  await db.transaction(async (tx) => {
    await save(tx, actor, `Changed ${section}`, values);
  });
}

/** Saves the reminder settings and plans the reminders of the appointments already booked again. */
export async function updateReminderSettings(actor: Actor, values: z.infer<typeof remindersSchema>): Promise<void> {
  if (values.remindersEnabled) {
    const status = messagingStatus();
    if (status.error) throw new UserError(status.error);
    if (!status[values.reminderChannel]) {
      throw new UserError(`${values.reminderChannel === "sms" ? "SMS" : "WhatsApp"} sending is not configured, so reminders cannot be switched on. See the README (Reminders).`);
    }
  }
  const times = formatList(values.reminderOffsetsMinutes.map(formatLeadTime));
  await db.transaction(async (tx) => {
    const { settings, changed } = await save(tx, actor, values.remindersEnabled ? `Set automatic reminders to go out ${times} before` : "Switched automatic reminders off", values);
    if (changed) await planReminders(tx, settings);
  });
}

/** Changes what a role may do. A list equal to the standard one is not stored, so the role follows the standard again. */
export async function setRolePermissions(actor: Actor, role: ConfigurableRole, permissions: readonly Permission[]): Promise<void> {
  await db.transaction(async (tx) => {
    const [row] = await tx.select({ overrides: clinicSettings.rolePermissions }).from(clinicSettings).where(eq(clinicSettings.id, 1)).for("update");
    const before = permissionsForRole(role, row.overrides);
    const after = new Set(permissions);
    const added = ALL_PERMISSIONS.filter((p) => after.has(p) && !before.has(p));
    const removed = ALL_PERMISSIONS.filter((p) => before.has(p) && !after.has(p));
    if (added.length + removed.length === 0) return;

    const standard = DEFAULT_ROLE_PERMISSIONS[role];
    const isStandard = standard.length === after.size && standard.every((p) => after.has(p));
    const { [role]: replaced, ...others } = row.overrides;
    void replaced;
    await tx
      .update(clinicSettings)
      .set({ rolePermissions: isStandard ? others : { ...others, [role]: ALL_PERMISSIONS.filter((p) => after.has(p)) }, updatedById: actor.id })
      .where(eq(clinicSettings.id, 1));
    await audit(tx, actor, {
      action: "settings.permissions",
      entityType: "settings",
      summary: `Changed what the ${ROLE_LABELS[role]} role may do`,
      changes: { ...(added.length && { allowed: added.map((p) => PERMISSIONS[p]) }), ...(removed.length && { withdrawn: removed.map((p) => PERMISSIONS[p]) }) },
    });
  });
}

/** Notes that the scheduler called, for the status in Settings → Security & system. */
export async function recordSchedulerRun(): Promise<void> {
  await db.update(clinicSettings).set({ schedulerRanAt: new Date() }).where(eq(clinicSettings.id, 1));
}

/* ------------------------------------------------------------------- logo */

/** The clinic's own logo as a PNG, or null while the built-in tooth mark is used. */
export async function loadLogo(): Promise<Uint8Array | null> {
  const [row] = await db.select({ image: clinicLogo.image }).from(clinicLogo).where(eq(clinicLogo.id, 1));
  return row?.image ?? null;
}

/** The settings as printed documents need them: with the logo's image. */
export type DocumentSettings = ClinicSettings & { logo: Uint8Array | null };

export async function loadDocumentSettings(): Promise<DocumentSettings> {
  const settings = await loadSettings();
  return { ...settings, logo: settings.logoUpdatedAt ? await loadLogo() : null };
}

/** Replaces the clinic's logo; null goes back to the built-in tooth mark. */
export async function saveLogo(actor: Actor, image: Uint8Array | null): Promise<void> {
  await db.transaction(async (tx) => {
    if (image) await tx.insert(clinicLogo).values({ id: 1, image }).onConflictDoUpdate({ target: clinicLogo.id, set: { image } });
    else await tx.delete(clinicLogo).where(eq(clinicLogo.id, 1));
    await tx.update(clinicSettings).set({ logoUpdatedAt: image ? new Date() : null, updatedById: actor.id }).where(eq(clinicSettings.id, 1));
    await audit(tx, actor, { action: "settings.logo", entityType: "settings", summary: image ? "Changed the clinic's logo" : "Removed the clinic's logo" });
  });
}

/* ------------------------------------------------------------------ reads */

/** The number each kind of record gets next. */
export async function nextNumbers(): Promise<Record<NumberedRecord, number>> {
  const next = (sequence: string) => sql`(select case when is_called then last_value + 1 else last_value end from ${sql.identifier(sequence)})::int`;
  const { rows } = await db.execute<Record<NumberedRecord, number>>(sql`
    select ${next("patient_code_seq")} as "patientId", ${next("invoice_number_seq")} as "invoice",
      ${next("receipt_number_seq")} as "receipt", ${next("rx_number_seq")} as "prescription"`);
  return rows[0];
}

/** The newest invoice and prescription, to look at how documents print. */
export async function latestDocuments(): Promise<{ invoiceId: string | null; prescriptionId: string | null }> {
  const [[invoice], [prescription]] = await Promise.all([
    db.select({ id: invoices.id }).from(invoices).where(ne(invoices.status, "void")).orderBy(desc(invoices.createdAt)).limit(1),
    db.select({ id: prescriptions.id }).from(prescriptions).orderBy(desc(prescriptions.createdAt)).limit(1),
  ]);
  return { invoiceId: invoice?.id ?? null, prescriptionId: prescription?.id ?? null };
}

/** How many people can sign in with each role. */
export async function countSignInsByRole(): Promise<Record<string, number>> {
  const rows = await db
    .select({ role: staff.role, count: sql<number>`count(*)::int` })
    .from(staff)
    .where(sql`${staff.loginEnabled} and ${staff.deletedAt} is null`)
    .groupBy(staff.role);
  return Object.fromEntries(rows.map((r) => [r.role, r.count]));
}
