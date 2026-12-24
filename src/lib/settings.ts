import { pluralize } from "./utils";

/** Constants and rules of the clinic's settings, shared by the settings forms and the server. */

/** Currencies the clinic can bill in: all with two decimal places, like every amount the app stores. */
export const CURRENCIES = {
  PKR: "Pakistani rupee",
  AED: "UAE dirham",
  AUD: "Australian dollar",
  CAD: "Canadian dollar",
  EUR: "Euro",
  GBP: "Pound sterling",
  INR: "Indian rupee",
  QAR: "Qatari riyal",
  SAR: "Saudi riyal",
  USD: "US dollar",
} as const;
export type Currency = keyof typeof CURRENCIES;
export const CURRENCY_CODES = Object.keys(CURRENCIES) as Currency[];

/** Steps between the times offered when booking (minutes). */
export const SLOT_STEPS = [5, 10, 15, 20, 30, 60];

/* -------------------------------------------------------------- numbering */

/** The records that get a number from the database, with the settings that shape it. */
export const NUMBERED_RECORDS = [
  { key: "patientId", label: "Patient ID", prefix: "patientIdPrefix", padding: "patientIdPadding" },
  { key: "invoice", label: "Invoice", prefix: "invoicePrefix", padding: "invoicePadding" },
  { key: "receipt", label: "Payment receipt", prefix: "receiptPrefix", padding: "receiptPadding" },
  { key: "prescription", label: "Prescription", prefix: "prescriptionPrefix", padding: "prescriptionPadding" },
] as const;
export type NumberedRecord = (typeof NUMBERED_RECORDS)[number]["key"];

export const NUMBER_PADDINGS = [3, 4, 5, 6, 7, 8];

/**
 * A prefix is at most 12 letters, digits, hyphens and slashes, and ends with something other than a digit:
 * that keeps the number itself apart, so a number issued under a new prefix can never repeat an old one.
 */
export const PREFIX_PATTERN = /^[A-Za-z0-9/-]{0,11}[A-Za-z/-]$/;

/** The number as the database writes it (format_code): formatCode("ADC-", 42, 6) is "ADC-000042". */
export function formatCode(prefix: string, n: number, padding: number): string {
  return prefix + String(n).padStart(padding, "0");
}

/* --------------------------------------------------- reminders and messages */

/** The usual times for an automatic reminder before the appointment (minutes); the clinic can add one of its own. */
export const REMINDER_OFFSETS = [2880, 1440, 240, 120, 60];

/** "2 days", "1 day", "4 hours". */
export function formatLeadTime(minutes: number): string {
  if (minutes % 1440 === 0) return pluralize(minutes / 1440, "day");
  if (minutes % 60 === 0) return pluralize(minutes / 60, "hour");
  return pluralize(minutes, "minute");
}

export const REMINDER_CHANNELS = ["whatsapp", "sms"] as const;
export type ReminderChannel = (typeof REMINDER_CHANNELS)[number];

const PATIENT = "The patient's name";
const CLINIC = "The clinic's name";
const PHONE = "The clinic's phone number";

/** The clinic's message texts. A {placeholder} is replaced with the patient's own details when the message is written. */
export const MESSAGE_TEMPLATES = {
  whatsappReminderTemplate: {
    label: "Appointment reminder",
    use: "Filled in on an appointment's page, ready to send. Also the text of automatic SMS reminders.",
    placeholders: { patient: PATIENT, clinic: CLINIC, date: "The day of the appointment", time: "When it starts", dentist: "The dentist's name", phone: PHONE },
  },
  whatsappFollowUpTemplate: {
    label: "Follow-up",
    use: "Filled in from the follow-up list and the patient's file.",
    placeholders: { patient: PATIENT, clinic: CLINIC, reason: "What the follow-up is for", date: "The day it is due", phone: PHONE },
  },
  whatsappPaymentTemplate: {
    label: "Outstanding balance",
    use: "Filled in from an unpaid invoice and the list of outstanding balances.",
    placeholders: { patient: PATIENT, clinic: CLINIC, amount: "What is still to be paid", invoice: "The invoice number", phone: PHONE },
  },
  whatsappLabTemplate: {
    label: "Lab work is back",
    use: "Filled in from the lab work that is ready to fit.",
    placeholders: { patient: PATIENT, clinic: CLINIC, work: "What was made, such as a crown", phone: PHONE },
  },
  whatsappRecallTemplate: {
    label: "Recall",
    use: "Filled in from the recall list: patients with treatment still to do, or not seen for a while. The sentence with {last_visit} is left out for someone who has no visit on record.",
    placeholders: { patient: PATIENT, clinic: CLINIC, last_visit: "The day they were last at the clinic", phone: PHONE },
  },
} as const satisfies Record<string, { label: string; use: string; placeholders: Record<string, string> }>;
export type MessageTemplate = keyof typeof MESSAGE_TEMPLATES;
export const MESSAGE_TEMPLATE_KEYS = Object.keys(MESSAGE_TEMPLATES) as MessageTemplate[];

/** Placeholders in the text that this message cannot fill in, such as a misspelt {patinet}. */
export function unknownPlaceholders(text: string, template: MessageTemplate): string[] {
  const names = [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
  return [...new Set(names)].filter((name) => !Object.hasOwn(MESSAGE_TEMPLATES[template].placeholders, name));
}

/* ------------------------------------------------------ contact and logo */

/** The label under an app's icon has room for about 12 letters: "ARFEEN DENTAL CARE" becomes "ARFEEN". */
export function shortName(name: string): string {
  return /^.{1,12}(?=\s|$)/.exec(name)?.[0] ?? name.slice(0, 12);
}

/** "C-1 Islam Plaza, Block 13, Federal B. Area, Karachi, Pakistan". */
export function fullAddress(settings: { address: string; city: string | null; country: string | null }): string {
  return [settings.address, settings.city, settings.country].filter(Boolean).join(", ");
}

/** Address of the clinic's own logo, or null while the built-in tooth mark is used. The version lets browsers keep each logo for good. */
export function logoUrl(settings: { logoUpdatedAt: Date | null }): string | null {
  return settings.logoUpdatedAt ? `/clinic-logo?v=${settings.logoUpdatedAt.getTime()}` : null;
}
