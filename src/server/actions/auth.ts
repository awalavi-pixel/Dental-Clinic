"use server";
import { and, eq, isNull, sql } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { doctors, staff } from "@/lib/db/schema";
import { LOGIN_LOCK_MINUTES, LOGIN_MAX_FAILURES, SESSION_COOKIE } from "@/lib/auth/constants";
import { burnPasswordCheck, hashPassword, passwordProblem, verifyPassword } from "@/lib/auth/password";
import { failure, handleActionError, success, UserError, validationFailure, type ActionResult } from "@/lib/action-result";
import { formToObject, optionalText, requiredText } from "@/lib/validation";
import { audit } from "../services/audit";
import { createSession, deleteOtherSessions, deleteSession, deleteStaffSessions } from "../services/sessions";
import { loadSettings } from "../services/settings";
import { actorFor, clientIp, currentSessionId, requirePermission, requireUser } from "../auth";

async function startSession(staffId: string) {
  const settings = await loadSettings();
  const h = await headers();
  const { token, expiresAt } = await createSession(staffId, settings, { ip: await clientIp(), userAgent: h.get("user-agent") });
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

function safeNext(next: unknown): string {
  return typeof next === "string" && next.startsWith("/") && !next.startsWith("//") ? next : "/";
}

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().min(1, "Enter your email"),
  password: z.string().min(1, "Enter your password"),
  next: z.string().optional(),
});

export async function signIn(formData: FormData): Promise<ActionResult> {
  const parsed = loginSchema.safeParse(formToObject(formData));
  if (!parsed.success) return validationFailure(parsed.error);
  const { email, password, next } = parsed.data;
  const generic = "Incorrect email or password.";
  const ip = await clientIp();

  try {
    const [user] = await db
      .select()
      .from(staff)
      .where(and(sql`lower(${staff.email}) = ${email}`, isNull(staff.deletedAt)));

    if (!user || !user.loginEnabled || !user.passwordHash || user.employmentStatus === "inactive") {
      await burnPasswordCheck(password);
      return failure(generic);
    }
    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      const minutes = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60_000);
      return failure(`Too many failed attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`);
    }
    if (!(await verifyPassword(password, user.passwordHash))) {
      const failures = user.failedLoginCount + 1;
      const lock = failures >= LOGIN_MAX_FAILURES;
      await db
        .update(staff)
        .set({ failedLoginCount: lock ? 0 : failures, lockedUntil: lock ? new Date(Date.now() + LOGIN_LOCK_MINUTES * 60_000) : null })
        .where(eq(staff.id, user.id));
      await audit(db, { id: user.id, name: user.fullName, ip }, {
        action: lock ? "auth.locked" : "auth.login_failed",
        entityType: "staff",
        entityId: user.id,
        summary: lock ? `Account locked for ${LOGIN_LOCK_MINUTES} minutes after repeated failed sign-ins` : "Failed sign-in attempt",
      });
      return failure(lock ? `Too many failed attempts. The account is locked for ${LOGIN_LOCK_MINUTES} minutes.` : generic);
    }

    await db.update(staff).set({ failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() }).where(eq(staff.id, user.id));
    await startSession(user.id);
    await audit(db, { id: user.id, name: user.fullName, ip }, { action: "auth.login", entityType: "staff", entityId: user.id, summary: "Signed in" });
  } catch (error) {
    return handleActionError(error);
  }
  redirect(safeNext(next));
}

export async function signOut(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await deleteSession(token);
  jar.delete(SESSION_COOKIE);
  redirect("/login");
}

const setupSchema = z
  .object({
    setupToken: z.string().min(1, "Enter the setup token"),
    fullName: requiredText(120),
    email: z.email("Enter a valid email address").trim().toLowerCase(),
    password: z.string(),
    confirm: z.string(),
    designation: optionalText(120),
    qualification: optionalText(120),
    specialization: optionalText(120),
    registrationNumber: optionalText(60),
  })
  .superRefine((v, ctx) => {
    const problem = passwordProblem(v.password);
    if (problem) ctx.addIssue({ code: "custom", path: ["password"], message: problem });
    if (v.password !== v.confirm) ctx.addIssue({ code: "custom", path: ["confirm"], message: "Passwords do not match" });
  });

/** First launch only: creates the clinic owner's account. Requires SETUP_TOKEN from the server environment. */
export async function completeSetup(formData: FormData): Promise<ActionResult> {
  const expected = process.env.SETUP_TOKEN;
  if (!expected) return failure("SETUP_TOKEN is not configured on the server.");
  const parsed = setupSchema.safeParse(formToObject(formData));
  if (!parsed.success) return validationFailure(parsed.error);
  const input = parsed.data;
  if (input.setupToken !== expected) return failure("The setup token is incorrect.", { setupToken: ["Incorrect token"] });

  try {
    const passwordHash = await hashPassword(input.password);
    const ownerId = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(42)`);
      const [{ owners }] = await tx.select({ owners: sql<number>`count(*)::int` }).from(staff).where(eq(staff.role, "owner"));
      if (owners > 0) return null;
      const [owner] = await tx
        .insert(staff)
        .values({
          fullName: input.fullName,
          designation: input.designation,
          role: "owner",
          email: input.email,
          loginEnabled: true,
          passwordHash,
          passwordChangedAt: new Date(),
          joiningDate: null,
        })
        .returning({ id: staff.id });
      await tx.insert(doctors).values({
        staffId: owner.id,
        qualification: input.qualification,
        specialization: input.specialization,
        registrationNumber: input.registrationNumber,
      });
      await audit(tx, { id: owner.id, name: input.fullName, ip: await clientIp() }, {
        action: "setup.complete",
        entityType: "staff",
        entityId: owner.id,
        summary: "Clinic owner account created during first-time setup",
      });
      return owner.id;
    });
    if (!ownerId) return failure("Setup has already been completed. Please sign in.");
    await startSession(ownerId);
  } catch (error) {
    return handleActionError(error);
  }
  redirect("/");
}

const passwordSchema = z
  .object({ current: z.string().min(1, "Enter your current password"), password: z.string(), confirm: z.string() })
  .superRefine((v, ctx) => {
    const problem = passwordProblem(v.password);
    if (problem) ctx.addIssue({ code: "custom", path: ["password"], message: problem });
    if (v.password !== v.confirm) ctx.addIssue({ code: "custom", path: ["confirm"], message: "Passwords do not match" });
    if (v.password === v.current) ctx.addIssue({ code: "custom", path: ["password"], message: "Choose a different password" });
  });

export async function changePassword(formData: FormData): Promise<ActionResult> {
  const user = await requireUser({ allowPasswordChange: true });
  const parsed = passwordSchema.safeParse(formToObject(formData));
  if (!parsed.success) return validationFailure(parsed.error);
  try {
    const [row] = await db.select({ hash: staff.passwordHash }).from(staff).where(eq(staff.id, user.id));
    if (!row?.hash || !(await verifyPassword(parsed.data.current, row.hash))) {
      return failure("Your current password is incorrect.", { current: ["Incorrect password"] });
    }
    await db
      .update(staff)
      .set({ passwordHash: await hashPassword(parsed.data.password), passwordChangedAt: new Date(), mustChangePassword: false })
      .where(eq(staff.id, user.id));
    // Sign out every other device, then start a fresh session here.
    await deleteStaffSessions(user.id);
    await startSession(user.id);
    await audit(db, await actorFor(user), { action: "auth.password_changed", entityType: "staff", entityId: user.id, summary: "Changed own password" });
  } catch (error) {
    return handleActionError(error);
  }
  redirect("/");
}

/** Signs the current user out of every other browser and device, keeping this one. */
export async function signOutOtherDevices(): Promise<ActionResult> {
  let ended: number;
  try {
    const user = await requirePermission();
    const keep = await currentSessionId();
    if (!keep) throw new UserError("Your session has expired. Please sign in again.");
    ended = await deleteOtherSessions(user.id, keep);
    const devices = `${ended} other device${ended === 1 ? "" : "s"}`;
    if (ended > 0) await audit(db, await actorFor(user), { action: "auth.signed_out_others", entityType: "staff", entityId: user.id, summary: `Signed out of ${devices}` });
  } catch (error) {
    return handleActionError(error);
  }
  revalidatePath("/account");
  return success(ended === 0 ? "No other devices were signed in." : `Signed out of ${ended} other device${ended === 1 ? "" : "s"}.`);
}
