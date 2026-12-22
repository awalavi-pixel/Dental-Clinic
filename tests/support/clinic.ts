/** Records for the tests, made through the validation and services the application itself uses. */
import { sql } from "drizzle-orm";
import { handleActionError } from "@/lib/action-result";
import { hashPassword } from "@/lib/auth/password";
import { db } from "@/lib/db";
import { doctors, staff } from "@/lib/db/schema";
import { addDays, today, type DateString } from "@/lib/dates";
import { permissionsForRole, type Permission, type Role } from "@/lib/permissions";
import { CALENDAR_COLORS } from "@/lib/staff";
import { bookingSchema, insertAppointment } from "@/server/services/appointments";
import { collectPayment, collectPaymentSchema, createInvoice, newInvoiceSchema, type InvoiceFormInput } from "@/server/services/billing";
import { recordSchema, recordTreatment, type RecordFormInput } from "@/server/services/clinical";
import { createPatient, medicalSchema, patientSchema } from "@/server/services/patients";
import type { RecordReader } from "@/server/services/record-access";
import { loadSettings, type ClinicSettings } from "@/server/services/settings";
import { createStaff, newStaffSchema, type StaffAdmin } from "@/server/services/staff";

export type Person = StaffAdmin & RecordReader;
export type Clinic = { settings: ClinicSettings; today: DateString; owner: Person; dentist: Person };

export const OWNER_LOGIN = { email: "owner@example.test", password: "Owner-pass-2026" };

/** The clinic after its first-time setup, with one more dentist. */
export async function openClinic(): Promise<Clinic> {
  const settings = await loadSettings();
  const [row] = await db
    .insert(staff)
    .values({ fullName: "Dr. Test Owner", role: "owner", email: OWNER_LOGIN.email, loginEnabled: true, passwordHash: await hashPassword(OWNER_LOGIN.password) })
    .returning({ id: staff.id });
  await db.insert(doctors).values({ staffId: row.id });
  const owner: Person = { id: row.id, name: "Dr. Test Owner", role: "owner", permissions: await permissionsOf("owner") };
  const dentist = await hire(owner, "dentist", { fullName: "Dr. Test Dentist" });
  return { settings, today: today(settings.timezone), owner, dentist };
}

/** Adds a staff member, without sign-in unless `loginEnabled` is "on". */
export async function hire(admin: StaffAdmin, role: Role, details: Record<string, unknown> = {}): Promise<Person & { temporaryPassword: string | null }> {
  const input = newStaffSchema.parse({ fullName: `Test ${role}`, role, employmentStatus: "active", calendarColor: CALENDAR_COLORS[0], acceptingAppointments: "on", ...details });
  const { id, temporaryPassword } = await createStaff(admin, input);
  return { id, name: input.fullName, role, permissions: await permissionsOf(role), temporaryPassword };
}

let phones = 0;

/** Registers a patient of the clinic's dentist with a phone number of their own. */
export async function register(clinic: Clinic, details: Record<string, unknown> = {}, medical: Record<string, unknown> = {}): Promise<{ id: string; patientCode: string }> {
  const input = patientSchema.parse({
    fullName: "Test Patient",
    phone: `0300-${String(1_000_000 + phones++)}`,
    registrationDate: clinic.today,
    category: "regular",
    registrationSource: "walk_in",
    assignedDentistId: clinic.dentist.id,
    ...details,
  });
  return createPatient(clinic.owner, input, medicalSchema.parse(medical), clinic.today);
}

/** Books an appointment, tomorrow at noon unless told otherwise. */
export async function book(clinic: Clinic, patientId: string, details: Record<string, unknown> = {}): Promise<string> {
  const input = bookingSchema.parse({ dentistId: clinic.dentist.id, date: addDays(clinic.today, 1), time: "12:00", durationMinutes: 30, source: "phone", ...details });
  const { id } = await db.transaction((tx) => insertAppointment(tx, clinic.owner, patientId, input, clinic.settings));
  return id;
}

type InvoiceDetails = Omit<Partial<InvoiceFormInput>, "items"> & { items: Partial<InvoiceFormInput["items"][number]>[] };

/** Creates an invoice, dated today unless told otherwise. */
export async function bill(clinic: Clinic, patientId: string, { items, ...details }: InvoiceDetails): Promise<string> {
  const input = newInvoiceSchema.parse({
    patientId,
    issueDate: clinic.today,
    payment: null,
    items: items.map((item) => ({ description: "Consultation", teeth: [], quantity: 1, ...item })),
    ...details,
  });
  return (await createInvoice(clinic.owner, input, clinic.settings, crypto.randomUUID())).id;
}

/** Receives a payment against one invoice, dated today at midnight unless told otherwise. */
export async function pay(clinic: Clinic, patientId: string, invoiceId: string, amount: string, details: Record<string, unknown> = {}): Promise<{ id: string; receiptNumber: string }> {
  const input = collectPaymentSchema.parse({ patientId, allocations: [{ invoiceId, amount }], method: "cash", paidOn: clinic.today, paidTime: "00:00", ...details });
  const [receipt] = await collectPayment(clinic.owner, input, clinic.settings, crypto.randomUUID());
  return receipt;
}

type TreatmentDetails = Omit<Partial<RecordFormInput>, "procedures" | "billing" | "followUp"> & {
  procedures: Partial<RecordFormInput["procedures"][number]>[];
  billing?: Partial<NonNullable<RecordFormInput["billing"]>>;
  followUp?: Partial<NonNullable<RecordFormInput["followUp"]>>;
};

/** Records a visit's treatment, completed today by the clinic's dentist unless told otherwise. */
export async function treat(clinic: Clinic, patientId: string, { procedures, ...details }: TreatmentDetails) {
  const input = recordSchema.parse({
    patientId,
    dentistId: clinic.dentist.id,
    performedOn: clinic.today,
    billing: null,
    followUp: null,
    completeVisit: true,
    procedures: procedures.map((p) => ({ teeth: [], surfaces: [], status: "completed", quantity: 1, unitPrice: "0", ...p })),
    ...details,
  });
  return recordTreatment(clinic.dentist, input, clinic.settings, crypto.randomUUID());
}

/** The id of a treatment in the clinic's catalogue. */
export async function treatmentId(name: string): Promise<string> {
  return value(sql`select id from treatments where name = ${name}`);
}

/** The single value a query returns. */
export async function value<T = string>(query: ReturnType<typeof sql>): Promise<T> {
  const { rows } = await db.execute(query);
  if (rows.length !== 1) throw new Error(`Expected one row, got ${rows.length}`);
  return Object.values(rows[0])[0] as T;
}

/** What someone in a role may do under the current settings. */
export async function permissionsOf(role: Role): Promise<Permission[]> {
  return [...permissionsForRole(role, (await loadSettings()).rolePermissions)];
}

/** Someone in a role who reads the clinic's records: its owner, its dentist, or a colleague who treats nobody. */
export async function readerIn(clinic: Clinic, role: Role): Promise<RecordReader> {
  const { id } = role === "owner" || role === "dentist" ? clinic[role] : { id: crypto.randomUUID() };
  return { id, permissions: await permissionsOf(role) };
}

/** What the person at the screen is told when an action is refused. */
export async function refusal(action: Promise<unknown>): Promise<string> {
  try {
    await action;
  } catch (error) {
    return handleActionError(error).error;
  }
  throw new Error("The action was expected to be refused, but it succeeded.");
}
