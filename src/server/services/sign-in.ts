import { and, eq, isNull, lte, or, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { staff } from "@/lib/db/schema";
import { UserError } from "@/lib/action-result";
import { LOGIN_LOCK_MINUTES, LOGIN_MAX_FAILURES } from "@/lib/auth/constants";
import { burnPasswordCheck, verifyPassword } from "@/lib/auth/password";
import { audit, type Actor } from "./audit";

const INCORRECT = "Incorrect email or password.";

/** This attempt is the last one allowed before the account is locked. */
const isLastAttempt = sql`${staff.failedLoginCount} + 1 >= ${LOGIN_MAX_FAILURES}`;

/**
 * Checks an email address (in lower case) and password, and returns who signed in. Every attempt is
 * counted before its password is checked, in one statement, so guesses sent at the same moment cannot
 * get past the limit; the right password sets the count back to zero.
 */
export async function checkSignIn(email: string, password: string, ip: string | null): Promise<Actor> {
  const [user] = await db
    .select({ id: staff.id, name: staff.fullName, passwordHash: staff.passwordHash, loginEnabled: staff.loginEnabled, employmentStatus: staff.employmentStatus })
    .from(staff)
    .where(and(sql`lower(${staff.email}) = ${email}`, isNull(staff.deletedAt)));
  if (!user?.passwordHash || !user.loginEnabled || user.employmentStatus === "inactive") {
    await burnPasswordCheck(password);
    throw new UserError(INCORRECT);
  }

  const [attempt] = await db
    .update(staff)
    .set({
      failedLoginCount: sql`case when ${isLastAttempt} then 0 else ${staff.failedLoginCount} + 1 end`,
      lockedUntil: sql`case when ${isLastAttempt} then now() + make_interval(mins => ${LOGIN_LOCK_MINUTES}) end`,
    })
    .where(and(eq(staff.id, user.id), or(isNull(staff.lockedUntil), lte(staff.lockedUntil, sql`now()`))))
    .returning({ lockedUntil: staff.lockedUntil });
  if (!attempt) throw new UserError(`Too many failed attempts. The account is locked for up to ${LOGIN_LOCK_MINUTES} minutes.`);

  const actor: Actor = { id: user.id, name: user.name, ip };
  if (!(await verifyPassword(password, user.passwordHash))) {
    const locked = attempt.lockedUntil !== null;
    await audit(db, actor, {
      action: locked ? "auth.locked" : "auth.login_failed",
      entityType: "staff",
      entityId: user.id,
      summary: locked ? `Account locked for ${LOGIN_LOCK_MINUTES} minutes after repeated failed sign-ins` : "Failed sign-in attempt",
    });
    throw new UserError(locked ? `Too many failed attempts. The account is locked for ${LOGIN_LOCK_MINUTES} minutes.` : INCORRECT);
  }
  await db.update(staff).set({ failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() }).where(eq(staff.id, user.id));
  return actor;
}
