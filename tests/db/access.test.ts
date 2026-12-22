import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { LOGIN_MAX_FAILURES } from "@/lib/auth/constants";
import { DEFAULT_ROLE_PERMISSIONS, togglePermission } from "@/lib/permissions";
import { auditPatientView, listAuditLog, listPatientTimeline, listStaffActivity } from "@/server/services/audit";
import { createSession, deleteOtherSessions, hashToken, validateSession } from "@/server/services/sessions";
import { billingSchema, hoursSchema, loadSettings, profileSchema, rolePermissionsSchema, setRolePermissions, updateSettings } from "@/server/services/settings";
import { checkSignIn } from "@/server/services/sign-in";
import { getStaffMember, listStaffSessions, newStaffSchema, resetStaffPassword, setStaffLogin, staffSchema, updateStaff } from "@/server/services/staff";
import { bill, book, hire, openClinic, OWNER_LOGIN, permissionsOf, readerIn, refusal, register, treat, treatmentId, value, type Clinic } from "../support/clinic";

let clinic: Clinic;
beforeAll(async () => {
  clinic = await openClinic();
});

const DEVICE = { ip: "10.0.0.1", userAgent: "Test" };
const form = async (id: string, change: object = {}) => {
  const member = await getStaffMember(id);
  return staffSchema.parse({ ...member, treatsPatients: member!.isDentist, calendarColor: member!.calendarColor ?? "#3979B9", acceptingAppointments: member!.acceptingAppointments ?? true, ...change });
};

describe("signing in", () => {
  it("takes the right password only, and says the same about an unknown email address", async () => {
    expect(await checkSignIn(OWNER_LOGIN.email, OWNER_LOGIN.password, "10.0.0.1")).toEqual({ id: clinic.owner.id, name: "Dr. Test Owner", ip: "10.0.0.1" });
    const wrong = await refusal(checkSignIn(OWNER_LOGIN.email, "not-it-2026", null));
    expect(wrong).toBe("Incorrect email or password.");
    expect(await refusal(checkSignIn("nobody@example.test", "not-it-2026", null))).toBe(wrong);
    await checkSignIn(OWNER_LOGIN.email, OWNER_LOGIN.password, null);
  });

  it("locks the account after repeated failures, even when the guesses arrive together", async () => {
    const member = await hire(clinic.owner, "receptionist", { email: "guess@example.test", loginEnabled: "on" });
    const guesses = await Promise.all(Array.from({ length: LOGIN_MAX_FAILURES * 2 }, (_, i) => refusal(checkSignIn("guess@example.test", `guess-${i}-2026`, null))));
    expect(guesses.filter((message) => message === "Incorrect email or password.")).toHaveLength(LOGIN_MAX_FAILURES - 1);
    expect(guesses.filter((message) => /locked for 15 minutes/.test(message))).toHaveLength(1);
    // Locked now, even for the right password, until the time is over.
    expect(await refusal(checkSignIn("guess@example.test", member.temporaryPassword!, null))).toMatch(/locked/);
    await db.execute(sql`update staff set locked_until = now() - interval '1 second' where id = ${member.id}`);
    await checkSignIn("guess@example.test", member.temporaryPassword!, null);
    expect(await getStaffMember(member.id)).toMatchObject({ isLocked: false, lastLoginAt: expect.any(Date) });
    expect(await value(sql`select count(*) from audit_logs where staff_id = ${member.id} and action = 'auth.locked'`)).toBe("1");
  }, 30_000);

  it("shuts out people without sign-in and people who left, at once", async () => {
    const member = await hire(clinic.owner, "accountant", { email: "leaver@example.test", loginEnabled: "on" });
    const { token } = await createSession(member.id, clinic.settings, DEVICE);
    expect(await validateSession(token, clinic.settings)).toMatchObject({ id: member.id, mustChangePassword: true });
    await updateStaff(clinic.owner, member.id, await form(member.id, { employmentStatus: "inactive" }));
    expect(await validateSession(token, clinic.settings)).toBeNull();
    expect(await refusal(checkSignIn("leaver@example.test", member.temporaryPassword!, null))).toBe("Incorrect email or password.");
  });
});

describe("sessions", () => {
  it("keeps only a hash of the token, and ends after idle time or the longest session", async () => {
    const start = async () => (await createSession(clinic.owner.id, clinic.settings, DEVICE)).token;
    const [idle, old, live] = [await start(), await start(), await start()];
    expect(await value(sql`select count(*) from sessions where id in (${idle}, ${old}, ${live})`)).toBe("0");
    await db.execute(sql`update sessions set last_active_at = now() - make_interval(mins => ${clinic.settings.sessionIdleMinutes + 1}) where id = ${hashToken(idle)}`);
    await db.execute(sql`update sessions set expires_at = now() where id = ${hashToken(old)}`);
    expect([await validateSession(idle, clinic.settings), await validateSession(old, clinic.settings), await validateSession("made-up", clinic.settings)]).toEqual([null, null, null]);
    expect(await validateSession(live, clinic.settings)).toMatchObject({ role: "owner", isDentist: true });
    const other = await start();
    expect(await deleteOtherSessions(clinic.owner.id, hashToken(live))).toBe(1);
    expect(await validateSession(other, clinic.settings)).toBeNull();
    expect(await listStaffSessions(clinic.owner.id, clinic.settings.sessionIdleMinutes)).toHaveLength(1);
  });

  it("ends everywhere when the password is reset", async () => {
    const member = await hire(clinic.owner, "manager", { email: "reset@example.test", loginEnabled: "on" });
    const { token } = await createSession(member.id, clinic.settings, DEVICE);
    const { temporaryPassword } = await resetStaffPassword(clinic.owner, member.id);
    expect(await validateSession(token, clinic.settings)).toBeNull();
    expect(await refusal(checkSignIn("reset@example.test", member.temporaryPassword!, null))).toMatch(/Incorrect/);
    await checkSignIn("reset@example.test", temporaryPassword, null);
  });
});

describe("staff accounts", () => {
  it("keeps owner accounts to owners and always leaves one who can sign in", async () => {
    const manager = await hire(clinic.owner, "manager");
    expect(await refusal(hire(manager, "owner"))).toMatch(/Only the clinic owner/);
    expect(await refusal(resetStaffPassword(manager, clinic.owner.id))).toMatch(/Only the clinic owner/);
    expect(await refusal(updateStaff(manager, clinic.owner.id, await form(clinic.owner.id, { fullName: "Taken over" })))).toMatch(/Only the clinic owner/);
    const second = await hire(clinic.owner, "owner", { email: "second@example.test", loginEnabled: "on" });
    await updateStaff(second, clinic.owner.id, await form(clinic.owner.id, { role: "manager" }));
    expect(await refusal(setStaffLogin(second, second.id, false))).toMatch(/your own sign-in/);
    expect(await refusal(setStaffLogin({ ...clinic.owner, role: "owner" }, second.id, false))).toMatch(/at least one active owner/);
    await updateStaff(second, clinic.owner.id, await form(clinic.owner.id, { role: "owner" }));
  });

  it("does not let anyone change their own role or leave a dentist with bookings", async () => {
    expect(await refusal(updateStaff(clinic.owner, clinic.owner.id, await form(clinic.owner.id, { role: "dentist" })))).toMatch(/your own role/);
    const dentist = await hire(clinic.owner, "dentist", { fullName: "Dr. Booked" });
    const { id: patientId } = await register(clinic);
    await book(clinic, patientId, { dentistId: dentist.id });
    expect(await refusal(updateStaff(clinic.owner, dentist.id, await form(dentist.id, { employmentStatus: "inactive" })))).toMatch(/Dr. Booked has 1 upcoming appointment/);
  });

  it("wants an email address to sign in, and one account per address", async () => {
    const base = { fullName: "New", role: "receptionist", employmentStatus: "active", calendarColor: "#3979B9" };
    expect(newStaffSchema.safeParse({ ...base, loginEnabled: "on" }).success).toBe(false);
    await hire(clinic.owner, "receptionist", { email: "Same@example.test" });
    expect(await refusal(hire(clinic.owner, "receptionist", { email: "same@EXAMPLE.test" }))).toMatch(/already uses this email/);
  });
});

describe("role permissions", () => {
  it("follows the clinic's own list, and the standard one again when they are the same", async () => {
    const standard = DEFAULT_ROLE_PERMISSIONS.receptionist;
    const change = async (permissions: readonly string[]) => {
      const input = rolePermissionsSchema.parse({ role: "receptionist", permissions });
      await setRolePermissions(clinic.owner, input.role, input.permissions);
    };
    expect(rolePermissionsSchema.safeParse({ role: "receptionist", permissions: ["clinical.write"] }).success).toBe(false);
    expect(rolePermissionsSchema.safeParse({ role: "owner", permissions: [] }).success).toBe(false);
    await change(togglePermission(standard, "medical.view", true));
    expect(await permissionsOf("receptionist")).toContain("medical.view");
    expect(await value(sql`select changes->>'allowed' from audit_logs where action = 'settings.permissions' order by at desc limit 1`)).toMatch(/medical/i);
    await change(standard);
    expect((await loadSettings()).rolePermissions).toEqual({});
  });
});

describe("the audit log", () => {
  it("shows what happened only to people who may read the record itself", async () => {
    const { id: patientId } = await register(clinic, { fullName: "Logged Patient" }, { conditions: ["Epilepsy"] });
    await treat(clinic, patientId, { procedures: [{ treatmentId: await treatmentId("Tooth Extraction"), teeth: ["48"] }] });
    await bill(clinic, patientId, { items: [{ unitPrice: "500" }] });
    const [dentist, receptionist, manager] = [await readerIn(clinic, "dentist"), await readerIn(clinic, "receptionist"), await readerIn(clinic, "manager")];
    const timeline = async (reader: typeof dentist) => (await listPatientTimeline(patientId, reader, 50)).map((e) => e.entityType);
    expect(await timeline(dentist)).toEqual(expect.arrayContaining(["treatment_record", "invoice"]));
    expect(await timeline(receptionist)).not.toContain("treatment_record");
    expect(await timeline(receptionist)).toContain("invoice");

    const page = { limit: 50, offset: 0 };
    const log = await listAuditLog({ patientId }, manager, clinic.settings.timezone, page);
    const hidden = log.rows.find((r) => r.entityType === "treatment_record");
    expect(hidden).toMatchObject({ summary: null, changes: null, staffName: "Dr. Test Dentist" });
    // Text that may not be read cannot be found by searching for it either.
    expect((await listAuditLog({ q: "Tooth Extraction" }, manager, clinic.settings.timezone, page)).total).toBe(0);
    expect((await listAuditLog({ q: "Tooth Extraction" }, dentist, clinic.settings.timezone, page)).total).toBe(1);
  });

  it("notes who opened a patient's file, once per half hour", async () => {
    const { id: patientId } = await register(clinic, { fullName: "Opened Patient" });
    for (let i = 0; i < 3; i++) await auditPatientView(clinic.dentist, patientId, "Opened Patient");
    const count = () => value(sql`select count(*) from audit_logs where patient_id = ${patientId} and action = 'patient.view'`);
    expect(await count()).toBe("1");
    await auditPatientView(clinic.owner, patientId, "Opened Patient");
    expect(await count()).toBe("2");
    const activity = await listStaffActivity(clinic.dentist.id, await readerIn(clinic, "manager"), 5);
    expect(activity[0]).toMatchObject({ action: "patient.view", patientId });
  });
});

describe("clinic settings", () => {
  it("saves what changed, logs it, and changes the numbers of new records only", async () => {
    const first = await register(clinic);
    const numbers = billingSchema.parse({ currency: "PKR", enabledPaymentMethods: ["cash", "card"], patientIdPrefix: "PT/", patientIdPadding: "8", invoicePrefix: "INV-", invoicePadding: "6", receiptPrefix: "RCP-", receiptPadding: "6", prescriptionPrefix: "RX-", prescriptionPadding: "6" });
    await updateSettings(clinic.owner, "billing and numbering", numbers);
    await updateSettings(clinic.owner, "billing and numbering", numbers);
    const second = await register(clinic);
    expect(first.patientCode).toMatch(/^ADC-\d{6}$/);
    expect(second.patientCode).toMatch(/^PT\/\d{8}$/);
    expect(await value(sql`select count(*) from audit_logs where action = 'settings.update'`)).toBe("1");
    expect(await value(sql`select count(*) from patients where patient_code = ${first.patientCode}`)).toBe("1");
  });

  it("refuses two records with the same prefix, closing before opening and text the documents cannot print", () => {
    const numbers = { currency: "PKR", enabledPaymentMethods: "cash", patientIdPrefix: "A-", patientIdPadding: "6", invoicePrefix: "a-", invoicePadding: "6", receiptPrefix: "RCP-", receiptPadding: "6", prescriptionPrefix: "RX-", prescriptionPadding: "6" };
    expect(billingSchema.safeParse(numbers).error?.issues[0].message).toMatch(/Already used for patient IDs/);
    expect(hoursSchema.safeParse({ openingTime: "21:30", closingTime: "11:30", workingDays: ["1"], slotMinutes: "15", defaultAppointmentMinutes: "30", inactivePatientMonths: "12" }).error?.issues[0].message).toMatch(/later than opening/);
    expect(profileSchema.safeParse({ name: "عارفین", address: "C-1", phone: "0334-3538315", facilities: "" }).success).toBe(false);
  });

  const profile = (change: object) => profileSchema.safeParse({ name: "Test Clinic", address: "C-1", phone: "0334-3538315", facilities: "", ...change });

  it("takes only text that the printed documents can show: a letterhead in English, a tagline also in Urdu", () => {
    expect(profile({ tagline: "صحت مند مسکراہٹ" }).success).toBe(true);
    expect(profile({ name: "عارفین ڈینٹل کیئر" }).error?.issues[0].message).toBe("English letters and common symbols only");
    expect(profile({ tagline: "Healthy smile 🙂" }).error?.issues[0].message).toMatch(/support English, Urdu/);
  });

  it("links legal pages only by a whole web address", () => {
    const privacyPolicy = (address: string) => profile({ privacyPolicyUrl: address });
    expect(privacyPolicy("https://example.com/privacy").data?.privacyPolicyUrl).toBe("https://example.com/privacy");
    expect(privacyPolicy("").data?.privacyPolicyUrl).toBeNull();
    for (const address of ["example.com/privacy", "javascript:alert(1)", "https://"]) {
      expect(privacyPolicy(address).error?.issues[0].message).toMatch(/starting with https/);
    }
  });
});
