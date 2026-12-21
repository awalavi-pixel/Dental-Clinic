import { and, asc, count, desc, eq, gte, inArray, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db, type DbOrTx, type Transaction } from "@/lib/db";
import { appointments, auditLogs, doctors, sessions, staff } from "@/lib/db/schema";
import { UserError } from "@/lib/action-result";
import { hashPassword, temporaryPassword } from "@/lib/auth/password";
import { ROLE_LABELS, ROLES, type Role } from "@/lib/permissions";
import { CALENDAR_COLORS, EMPLOYMENT_STATUSES } from "@/lib/staff";
import { checkbox, optionalDate, optionalEmail, optionalPhone, optionalText, requiredText } from "@/lib/validation";
import { audit, diff, type Actor } from "./audit";
import { liveSession } from "./sessions";
import { escapeLike } from "./search";

/** An active staff member with a dentist profile; returns their name. */
export async function requireDentist(conn: DbOrTx, id: string): Promise<string> {
  const [dentist] = await conn
    .select({ name: staff.fullName })
    .from(staff)
    .innerJoin(doctors, eq(doctors.staffId, staff.id))
    .where(and(eq(staff.id, id), isNull(staff.deletedAt), ne(staff.employmentStatus, "inactive")));
  if (!dentist) throw new UserError("Select an active dentist.");
  return dentist.name;
}

/* ------------------------------------------------------------------ input */

export const staffSchema = z.object({
  fullName: requiredText(120, "Enter the full name"),
  designation: optionalText(120),
  role: z.enum(ROLES, { error: "Choose a role" }),
  phone: optionalPhone(),
  email: optionalEmail(),
  joiningDate: optionalDate(),
  employmentStatus: z.enum(EMPLOYMENT_STATUSES, { error: "Choose a status" }),
  notes: optionalText(1000),
  treatsPatients: checkbox(),
  qualification: optionalText(120),
  specialization: optionalText(120),
  registrationNumber: optionalText(60),
  calendarColor: z.enum(CALENDAR_COLORS, { error: "Choose a colour" }),
  acceptingAppointments: checkbox(),
});

export type StaffInput = z.infer<typeof staffSchema>;

/** Adding someone can also give them sign-in; the sign-in name is their email address. */
export const newStaffSchema = staffSchema.extend({ loginEnabled: checkbox() }).superRefine((v, ctx) => {
  if (v.loginEnabled && !v.email) ctx.addIssue({ code: "custom", path: ["email"], message: "An email address is needed to sign in" });
});

export type NewStaffInput = z.infer<typeof newStaffSchema>;

/** Who the administrator is, for the rules on owner accounts and on one's own account. */
export type StaffAdmin = Actor & { role: Role };

/* ---------------------------------------------------------------- helpers */

/** Dentists always have a dentist profile; anyone else has one when they treat patients. */
function treats(input: StaffInput): boolean {
  return input.role === "dentist" || input.treatsPatients;
}

function personColumns(input: StaffInput) {
  return {
    fullName: input.fullName,
    designation: input.designation,
    role: input.role,
    phone: input.phone,
    email: input.email?.toLowerCase() ?? null,
    joiningDate: input.joiningDate,
    employmentStatus: input.employmentStatus,
    notes: input.notes,
  };
}

function doctorColumns(input: StaffInput) {
  return {
    qualification: input.qualification,
    specialization: input.specialization,
    registrationNumber: input.registrationNumber,
    calendarColor: input.calendarColor,
    acceptingAppointments: input.acceptingAppointments,
  };
}

function ownerRule(admin: StaffAdmin, ...roles: Role[]) {
  if (admin.role !== "owner" && roles.includes("owner")) throw new UserError("Only the clinic owner can add, change or give the owner role to an owner account.");
}

/** Refuses a change that would leave the clinic without an active owner who can sign in. */
async function keepAnOwner(tx: Transaction, id: string) {
  const [{ others }] = await tx
    .select({ others: count() })
    .from(staff)
    .where(and(eq(staff.role, "owner"), ne(staff.id, id), isNull(staff.deletedAt), eq(staff.loginEnabled, true), ne(staff.employmentStatus, "inactive")));
  if (others === 0) throw new UserError("The clinic must keep at least one active owner who can sign in.");
}

/** Booked appointments still ahead for a dentist. */
export async function countUpcomingAppointments(conn: DbOrTx, dentistId: string): Promise<number> {
  const [{ upcoming }] = await conn
    .select({ upcoming: count() })
    .from(appointments)
    .where(and(eq(appointments.dentistId, dentistId), inArray(appointments.status, ["scheduled", "confirmed"]), gte(appointments.startsAt, sql`now()`)));
  return upcoming;
}

/** A dentist who stops treating patients must not keep upcoming bookings that no one would see to. */
async function refuseIfBooked(tx: Transaction, id: string, name: string) {
  const upcoming = await countUpcomingAppointments(tx, id);
  if (upcoming > 0) {
    const them = upcoming === 1 ? "it" : "them";
    throw new UserError(`${name} has ${upcoming} upcoming appointment${upcoming === 1 ? "" : "s"}. Move ${them} to another dentist or cancel ${them} first.`);
  }
}

async function lockStaff(tx: Transaction, id: string) {
  const [row] = await tx
    .select({
      fullName: staff.fullName,
      designation: staff.designation,
      role: staff.role,
      phone: staff.phone,
      email: staff.email,
      joiningDate: staff.joiningDate,
      employmentStatus: staff.employmentStatus,
      notes: staff.notes,
      loginEnabled: staff.loginEnabled,
    })
    .from(staff)
    .where(and(eq(staff.id, id), isNull(staff.deletedAt)))
    .for("update");
  if (!row) throw new UserError("This staff member no longer exists.");
  return row;
}

/** Signs a staff member out everywhere. */
async function endSessions(tx: Transaction, id: string) {
  await tx.delete(sessions).where(eq(sessions.staffId, id));
}

/* ----------------------------------------------------------------- writes */

/** Adds a staff member. With sign-in, returns the temporary password to hand over (shown once, never stored in clear). */
export async function createStaff(admin: StaffAdmin, input: NewStaffInput): Promise<{ id: string; temporaryPassword: string | null }> {
  ownerRule(admin, input.role);
  const password = input.loginEnabled ? temporaryPassword() : null;
  const passwordHash = password ? await hashPassword(password) : null;
  const id = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(staff)
      .values({ ...personColumns(input), loginEnabled: input.loginEnabled, passwordHash, mustChangePassword: input.loginEnabled })
      .returning({ id: staff.id });
    if (treats(input)) await tx.insert(doctors).values({ staffId: row.id, ...doctorColumns(input) });
    await audit(tx, admin, {
      action: "staff.create",
      entityType: "staff",
      entityId: row.id,
      summary: `Added ${input.fullName} as ${ROLE_LABELS[input.role]}${treats(input) ? ", treating patients" : ""}${input.loginEnabled ? ", with sign-in" : ""}`,
    });
    return row.id;
  });
  return { id, temporaryPassword: password };
}

export async function updateStaff(admin: StaffAdmin, id: string, input: StaffInput): Promise<void> {
  await db.transaction(async (tx) => {
    const before = await lockStaff(tx, id);
    ownerRule(admin, before.role, input.role);
    if (id === admin.id && input.role !== before.role) throw new UserError("You cannot change your own role.");
    if (id === admin.id && input.employmentStatus === "inactive") throw new UserError("You cannot make your own account inactive.");
    if (before.role === "owner" && (input.role !== "owner" || input.employmentStatus === "inactive")) await keepAnOwner(tx, id);
    if (before.loginEnabled && !input.email) throw new UserError("This person signs in with their email address. Turn off sign-in before removing it.");

    const [doctor] = await tx.select().from(doctors).where(eq(doctors.staffId, id));
    const couldTreat = !!doctor && before.employmentStatus !== "inactive";
    if (couldTreat && (!treats(input) || input.employmentStatus === "inactive")) await refuseIfBooked(tx, id, before.fullName);
    const person = personColumns(input);
    const changes = {
      ...diff(before, person),
      ...diff({ treatsPatients: !!doctor }, { treatsPatients: treats(input) }),
      ...(doctor && treats(input) ? diff(doctor, doctorColumns(input)) : {}),
    };
    if (Object.keys(changes).length === 0) return;

    await tx.update(staff).set(person).where(eq(staff.id, id));
    if (treats(input)) {
      await tx.insert(doctors).values({ staffId: id, ...doctorColumns(input) }).onConflictDoUpdate({ target: doctors.staffId, set: doctorColumns(input) });
    } else if (doctor) {
      await tx.delete(doctors).where(eq(doctors.staffId, id));
    }
    if (input.employmentStatus === "inactive") await endSessions(tx, id);
    await audit(tx, admin, { action: "staff.update", entityType: "staff", entityId: id, summary: `Updated the staff record of ${input.fullName}`, changes });
  });
}

/** Turns sign-in on (with a new temporary password, returned) or off (signing the person out everywhere). */
export async function setStaffLogin(admin: StaffAdmin, id: string, enabled: boolean): Promise<{ temporaryPassword: string | null }> {
  const password = enabled ? temporaryPassword() : null;
  const passwordHash = password ? await hashPassword(password) : null;
  await db.transaction(async (tx) => {
    const before = await lockStaff(tx, id);
    ownerRule(admin, before.role);
    if (before.loginEnabled === enabled) throw new UserError(enabled ? "This person can already sign in." : "This person already cannot sign in.");
    if (enabled) {
      if (!before.email) throw new UserError("Add an email address first: it is the sign-in name.");
      if (before.employmentStatus === "inactive") throw new UserError("Make the account active first.");
      await tx.update(staff).set({ loginEnabled: true, passwordHash, mustChangePassword: true, failedLoginCount: 0, lockedUntil: null }).where(eq(staff.id, id));
    } else {
      if (id === admin.id) throw new UserError("You cannot turn off your own sign-in.");
      if (before.role === "owner") await keepAnOwner(tx, id);
      await tx.update(staff).set({ loginEnabled: false }).where(eq(staff.id, id));
      await endSessions(tx, id);
    }
    await audit(tx, admin, {
      action: enabled ? "staff.login_enabled" : "staff.login_disabled",
      entityType: "staff",
      entityId: id,
      summary: enabled ? `Gave ${before.fullName} sign-in, with a temporary password` : `Turned off sign-in for ${before.fullName} and signed them out`,
    });
  });
  return { temporaryPassword: password };
}

/** Issues a new temporary password (returned), unlocks the account and signs the person out everywhere. */
export async function resetStaffPassword(admin: StaffAdmin, id: string): Promise<{ temporaryPassword: string }> {
  if (id === admin.id) throw new UserError("Use Change password for your own account.");
  const password = temporaryPassword();
  const passwordHash = await hashPassword(password);
  await db.transaction(async (tx) => {
    const before = await lockStaff(tx, id);
    ownerRule(admin, before.role);
    if (!before.loginEnabled) throw new UserError("This person cannot sign in. Turn on sign-in instead.");
    await tx.update(staff).set({ passwordHash, mustChangePassword: true, failedLoginCount: 0, lockedUntil: null }).where(eq(staff.id, id));
    await endSessions(tx, id);
    await audit(tx, admin, { action: "staff.password_reset", entityType: "staff", entityId: id, summary: `Reset the password of ${before.fullName} and signed them out` });
  });
  return { temporaryPassword: password };
}

/* ------------------------------------------------------------------ reads */

export type StaffFilters = { q?: string; role?: Role; status?: (typeof EMPLOYMENT_STATUSES)[number] };

const listColumns = {
  id: staff.id,
  fullName: staff.fullName,
  designation: staff.designation,
  role: staff.role,
  phone: staff.phone,
  email: staff.email,
  joiningDate: staff.joiningDate,
  employmentStatus: staff.employmentStatus,
  loginEnabled: staff.loginEnabled,
  mustChangePassword: staff.mustChangePassword,
  lockedUntil: staff.lockedUntil,
  isLocked: sql<boolean>`coalesce(${staff.lockedUntil} > now(), false)`,
  lastLoginAt: staff.lastLoginAt,
  isDentist: sql<boolean>`${doctors.staffId} is not null`,
  qualification: doctors.qualification,
  calendarColor: doctors.calendarColor,
};

export async function listStaff(filters: StaffFilters) {
  const conditions: SQL[] = [isNull(staff.deletedAt)];
  if (filters.q) {
    const like = `%${escapeLike(filters.q)}%`;
    conditions.push(or(sql`${staff.fullName} ilike ${like}`, sql`${staff.email} ilike ${like}`, sql`${staff.phone} ilike ${like}`, sql`${staff.designation} ilike ${like}`)!);
  }
  if (filters.role) conditions.push(eq(staff.role, filters.role));
  if (filters.status) conditions.push(eq(staff.employmentStatus, filters.status));
  return db
    .select(listColumns)
    .from(staff)
    .leftJoin(doctors, eq(doctors.staffId, staff.id))
    .where(and(...conditions))
    .orderBy(sql`${staff.employmentStatus} = 'inactive'`, asc(staff.fullName));
}

export type StaffRow = Awaited<ReturnType<typeof listStaff>>[number];

/** A staff record for its profile and edit form. The password hash never leaves this module. */
export async function getStaffMember(id: string) {
  const [row] = await db
    .select({
      ...listColumns,
      notes: staff.notes,
      createdAt: staff.createdAt,
      passwordChangedAt: staff.passwordChangedAt,
      specialization: doctors.specialization,
      registrationNumber: doctors.registrationNumber,
      acceptingAppointments: doctors.acceptingAppointments,
    })
    .from(staff)
    .leftJoin(doctors, eq(doctors.staffId, staff.id))
    .where(and(eq(staff.id, id), isNull(staff.deletedAt)));
  return row ?? null;
}

export type StaffMember = NonNullable<Awaited<ReturnType<typeof getStaffMember>>>;

/** What a staff member did in the system, newest first (the audit log filtered to them). */
export async function listStaffActivity(staffId: string, limit = 50) {
  return db
    .select({ id: auditLogs.id, at: auditLogs.at, action: auditLogs.action, summary: auditLogs.summary, patientId: auditLogs.patientId })
    .from(auditLogs)
    .where(eq(auditLogs.staffId, staffId))
    .orderBy(desc(auditLogs.at), desc(auditLogs.id))
    .limit(limit);
}

/** The devices a staff member is signed in on: sessions past neither their expiry nor the idle timeout. */
export async function listStaffSessions(staffId: string, idleMinutes: number) {
  return db
    .select({ id: sessions.id, createdAt: sessions.createdAt, lastActiveAt: sessions.lastActiveAt, ipAddress: sessions.ipAddress, userAgent: sessions.userAgent })
    .from(sessions)
    .where(and(eq(sessions.staffId, staffId), liveSession(idleMinutes)))
    .orderBy(desc(sessions.lastActiveAt));
}
