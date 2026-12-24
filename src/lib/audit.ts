import { formatDate, formatDateTime, formatWorkingDays, isDateString } from "./dates";
import { formatAmount } from "./money";
import { RECORD_PERMISSIONS, type Permission } from "./permissions";
import { formatLeadTime } from "./settings";

/** Vocabulary of the audit log: what entries are about, who may read their details, and where their records open. */

type Entry = { entityType: AuditEntity; entityId: string | null; patientId: string | null };

type Entity = {
  label: string;
  area: AuditArea;
  /** Needed to read what an entry of this kind says; without it only the fact that it happened is shown. */
  permission?: Permission;
  /** Where the record opens. */
  page: (entry: Pick<Entry, "entityId" | "patientId">) => string | null;
};

/** Groups of records for filtering the log. */
export const AUDIT_AREAS = {
  patients: "Patient files",
  scheduling: "Appointments & follow-ups",
  clinical: "Clinical records",
  billing: "Billing & cash",
  inventory: "Inventory",
  staff: "Staff & sign-ins",
  settings: "Settings & catalogue",
  exports: "Reports & exports",
} as const;
export type AuditArea = keyof typeof AUDIT_AREAS;
export const AUDIT_AREA_KEYS = Object.keys(AUDIT_AREAS) as AuditArea[];

/** Kinds of entry: changes to records, records opened, printed or exported, and sign-ins. */
export const AUDIT_KINDS = { changes: "Changes", access: "Opened, printed or exported", signin: "Sign-ins" } as const;
export type AuditKind = keyof typeof AUDIT_KINDS;
export const AUDIT_KIND_KEYS = Object.keys(AUDIT_KINDS) as AuditKind[];

const own = (path: string): Entity["page"] => (e) => (e.entityId ? `${path}/${e.entityId}` : null);
const patientTab = (tab: string): Entity["page"] => (e) => (e.patientId ? `/patients/${e.patientId}?tab=${tab}` : null);
const list = (href: string): Entity["page"] => () => href;

const ENTITIES = {
  patient: { label: "Patient", area: "patients", permission: "patients.view", page: own("/patients") },
  medical_history: { label: "Medical history", area: "clinical", permission: "medical.view", page: own("/patients") },
  patient_note: { label: "Patient note", area: "patients", permission: "patients.view", page: patientTab("notes") },
  communication: { label: "Message", area: "patients", permission: "patients.view", page: patientTab("messages") },
  document: { label: "Document", area: "patients", permission: "documents.view", page: patientTab("documents") },
  consent: { label: "Consent", area: "patients", permission: "documents.view", page: patientTab("documents") },
  appointment: { label: "Appointment", area: "scheduling", permission: "appointments.view", page: own("/appointments") },
  day_off: { label: "Days off", area: "scheduling", permission: "appointments.view", page: list("/calendar/days-off") },
  follow_up: { label: "Follow-up", area: "scheduling", permission: "followups.manage", page: patientTab("appointments") },
  visit: { label: "Visit", area: "clinical", permission: "patients.view", page: patientTab("visits") },
  treatment_record: { label: "Treatment", area: "clinical", permission: "medical.view", page: patientTab("visits") },
  treatment_plan: { label: "Treatment plan", area: "clinical", permission: "medical.view", page: patientTab("plans") },
  dental_chart: { label: "Dental chart", area: "clinical", permission: "medical.view", page: patientTab("chart") },
  prescription: { label: "Prescription", area: "clinical", permission: "medical.view", page: own("/prescriptions") },
  lab_order: { label: "Lab order", area: "clinical", permission: "lab.manage", page: own("/lab") },
  invoice: { label: "Invoice", area: "billing", permission: "billing.view", page: own("/billing/invoices") },
  payment: { label: "Payment", area: "billing", permission: "billing.view", page: patientTab("billing") },
  expense: { label: "Expense", area: "billing", permission: "expenses.view", page: list("/expenses") },
  closing: { label: "Daily closing", area: "billing", permission: "closing.manage", page: (e) => `/reports?tab=closing&date=${e.entityId}` },
  inventory: { label: "Inventory item", area: "inventory", permission: "inventory.view", page: own("/inventory") },
  supplier: { label: "Supplier", area: "inventory", permission: "inventory.view", page: list("/inventory?tab=suppliers") },
  staff: { label: "Staff account", area: "staff", page: own("/staff") },
  treatment: { label: "Treatment catalogue", area: "settings", page: list("/treatments/catalogue") },
  prescription_template: { label: "Prescription template", area: "settings", page: list("/prescriptions?tab=templates") },
  settings: { label: "Settings", area: "settings", page: list("/settings") },
  report: { label: "Report", area: "exports", page: list("/reports") },
  data_export: { label: "Data export", area: "exports", page: list("/settings/export") },
  backup: { label: "Backup", area: "exports", page: () => null },
} satisfies Record<string, Entity>;

/** What an audit entry can be about. Every kind is described above, so each has a label, a page and a rule for who may read it. */
export type AuditEntity = keyof typeof ENTITIES;
const entities: Record<AuditEntity, Entity> = ENTITIES;
const ENTITY_KEYS = Object.keys(ENTITIES) as AuditEntity[];

export const entityLabel = (type: AuditEntity): string => entities[type].label;

/** The page of the record an entry is about, or null when it has none. */
export const auditHref = (entry: Entry): string | null => entities[entry.entityType].page(entry);

export const entitiesOf = (area: AuditArea): AuditEntity[] => ENTITY_KEYS.filter((type) => entities[type].area === area);

/** The kinds that belong to a patient's clinical record: a dentist reads their entries for the patients they treat. */
export const RECORD_ENTITIES: AuditEntity[] = ENTITY_KEYS.filter((type) => RECORD_PERMISSIONS.some((p) => p === entities[type].permission));

/** The kinds of record whose entries someone with these permissions may not read. */
export function closedEntities(permissions: readonly Permission[]): AuditEntity[] {
  return ENTITY_KEYS.filter((type) => {
    const { permission } = entities[type];
    return permission && !permissions.includes(permission);
  });
}

/* ---------------------------------------------------------------- changes */

/** One recorded value: before and after, or only a value (`from` left out). */
export type AuditChange = { field: string; from?: unknown; to: unknown };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The details stored with an entry as a flat list. An edited invoice is stored whole, before and after: only what differs is listed. */
export function listChanges(changes: unknown): AuditChange[] {
  if (!isRecord(changes)) return [];
  const { before, after, ...rest } = changes;
  const edits =
    isRecord(before) && isRecord(after)
      ? Object.keys(after)
          .filter((field) => !same(before[field], after[field]))
          .map((field) => ({ field, from: before[field], to: after[field] }))
      : [];
  const values = Object.entries(rest).map(([field, value]) =>
    isRecord(value) && "from" in value && "to" in value ? { field, from: value.from, to: value.to } : { field, to: value },
  );
  return [...edits, ...values];
}

const FIELD_NAMES: Record<string, string> = {
  cnic: "CNIC",
  sku: "SKU",
  whatsapp: "WhatsApp",
  whatsappReminderTemplate: "reminder text",
  whatsappFollowUpTemplate: "follow-up text",
  whatsappPaymentTemplate: "balance text",
  whatsappLabTemplate: "lab work text",
  whatsappRecallTemplate: "recall text",
  reminderOffsetsMinutes: "sent before",
};

/** Settings stored as numbers that mean something else. */
const FIELD_VALUES: Record<string, (value: number[]) => string> = {
  workingDays: formatWorkingDays,
  reminderOffsetsMinutes: (minutes) => minutes.map(formatLeadTime).join(", "),
};

/** A stored field as words: "standardPrice" → "standard price", "dentistId" → "dentist". */
export function fieldWords(field: string): string {
  return FIELD_NAMES[field] ?? field.replace(/Id$/, "").replace(/([a-z\d])([A-Z])/g, "$1 $2").toLowerCase();
}

/** The same as a label: "Standard price". */
export function fieldName(field: string): string {
  const words = fieldWords(field);
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const DECIMAL = /^-?\d+\.\d{2}$/;
const CODE = /^[a-z]+(_[a-z]+)+$/;

type ValueContext = { timeZone: string; /** Names behind the ids of staff, treatments and suppliers. */ names: ReadonlyMap<string, string> };

/** The value stored for a field as people read it. */
export function formatChange(field: string, value: unknown, context: ValueContext): string {
  if (Object.hasOwn(FIELD_VALUES, field) && Array.isArray(value)) return FIELD_VALUES[field](value);
  return formatValue(value, context);
}

function formatValue(value: unknown, context: ValueContext): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "string") {
    if (UUID.test(value)) return context.names.get(value) ?? "Another record";
    if (INSTANT.test(value)) return formatDateTime(new Date(value), context.timeZone);
    if (isDateString(value)) return formatDate(value);
    if (DECIMAL.test(value)) return formatAmount(value);
    return CODE.test(value) ? value.replaceAll("_", " ") : value;
  }
  if (Array.isArray(value)) return value.length ? value.map((v) => formatValue(v, context)).join(value.some(isRecord) ? "; " : ", ") : "—";
  if (isRecord(value)) {
    return Object.entries(value)
      .filter(([, v]) => v !== null && v !== "" && !(Array.isArray(v) && v.length === 0))
      .map(([field, v]) => `${fieldName(field)}: ${formatValue(v, context)}`)
      .join(", ");
  }
  return String(value);
}
