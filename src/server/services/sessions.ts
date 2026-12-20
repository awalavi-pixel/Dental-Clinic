import { createHash, randomBytes } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { doctors, sessions, staff } from "@/lib/db/schema";
import type { ClinicSettings } from "./settings";

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function createSession(
  staffId: string,
  settings: Pick<ClinicSettings, "sessionMaxHours">,
  meta: { ip: string | null; userAgent: string | null },
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + settings.sessionMaxHours * 3_600_000);
  await db.insert(sessions).values({
    id: hashToken(token),
    staffId,
    expiresAt,
    ipAddress: meta.ip,
    userAgent: meta.userAgent?.slice(0, 300) ?? null,
  });
  return { token, expiresAt };
}

export type SessionStaff = {
  id: string;
  fullName: string;
  email: string | null;
  role: (typeof staff.$inferSelect)["role"];
  designation: string | null;
  mustChangePassword: boolean;
  isDentist: boolean;
};

/**
 * Returns the signed-in staff member for a session token, or null when the session is unknown,
 * past its absolute expiry, idle for longer than the configured timeout, or the account is disabled.
 */
export async function validateSession(
  token: string,
  settings: Pick<ClinicSettings, "sessionIdleMinutes">,
): Promise<SessionStaff | null> {
  const id = hashToken(token);
  const [row] = await db
    .select({
      session: sessions,
      staff: {
        id: staff.id,
        fullName: staff.fullName,
        email: staff.email,
        role: staff.role,
        designation: staff.designation,
        mustChangePassword: staff.mustChangePassword,
        loginEnabled: staff.loginEnabled,
        employmentStatus: staff.employmentStatus,
      },
      doctorId: doctors.staffId,
    })
    .from(sessions)
    .innerJoin(staff, and(eq(staff.id, sessions.staffId), isNull(staff.deletedAt)))
    .leftJoin(doctors, eq(doctors.staffId, staff.id))
    .where(eq(sessions.id, id));
  if (!row) return null;

  const now = Date.now();
  const idleLimit = settings.sessionIdleMinutes * 60_000;
  const expired = row.session.expiresAt.getTime() <= now || now - row.session.lastActiveAt.getTime() > idleLimit;
  const disabled = !row.staff.loginEnabled || row.staff.employmentStatus === "inactive";
  if (expired || disabled) {
    await db.delete(sessions).where(eq(sessions.id, id));
    return null;
  }
  // Sliding idle timeout; written at most once a minute to keep page loads cheap.
  if (now - row.session.lastActiveAt.getTime() > 60_000) {
    await db.update(sessions).set({ lastActiveAt: new Date(now) }).where(eq(sessions.id, id));
  }
  return {
    id: row.staff.id,
    fullName: row.staff.fullName,
    email: row.staff.email,
    role: row.staff.role,
    designation: row.staff.designation,
    mustChangePassword: row.staff.mustChangePassword,
    isDentist: row.doctorId !== null,
  };
}

export async function deleteSession(token: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.id, hashToken(token)));
}

export async function deleteStaffSessions(staffId: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.staffId, staffId));
}
