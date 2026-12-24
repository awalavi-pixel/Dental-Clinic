import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { SESSION_COOKIE } from "@/lib/auth/constants";
import { db } from "@/lib/db";
import { clinicWide, permissionsForRole, type Permission } from "@/lib/permissions";
import { UserError } from "@/lib/action-result";
import { mayOpenRecord, type RecordActor } from "./services/record-access";
import { hashToken, validateSession, type SessionStaff } from "./services/sessions";
import { loadSettings, type ClinicSettings } from "./services/settings";

export type CurrentUser = SessionStaff & { permissions: Permission[] };

/** Clinic settings, loaded once per request. */
export const getSettings = cache(async (): Promise<ClinicSettings> => loadSettings());

export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const settings = await getSettings();
  const staff = await validateSession(token, settings);
  if (!staff) return null;
  return { ...staff, permissions: [...permissionsForRole(staff.role, settings.rolePermissions)] };
});

/** The id of this request's session (a hash of the cookie's token), to tell this device from the others. */
export async function currentSessionId(): Promise<string | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return token ? hashToken(token) : null;
}

export function can(user: Pick<CurrentUser, "permissions">, permission: Permission): boolean {
  return user.permissions.includes(permission);
}

/**
 * The person as far as one patient's file goes. Dentists open the clinical records of the patients they treat; on
 * the file of someone else's patient they have no clinical permissions and see what the front desk sees.
 */
export async function forPatient(user: CurrentUser, patientId: string): Promise<CurrentUser> {
  return (await mayOpenRecord(db, user, patientId)) ? user : { ...user, permissions: clinicWide(user.permissions) };
}

/** For pages and layouts: redirects to the login screen when there is no valid session. */
export async function requireUser(options: { allowPasswordChange?: boolean } = {}): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.mustChangePassword && !options.allowPasswordChange) redirect("/change-password");
  return user;
}

/** For server actions and route handlers: throws a user-facing error without the permission. */
export async function requirePermission(...required: Permission[]): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) throw new UserError("Your session has expired. Please sign in again.");
  if (user.mustChangePassword) throw new UserError("Please change your password before continuing.");
  for (const permission of required) {
    if (!can(user, permission)) throw new UserError("You do not have permission to do this.");
  }
  return user;
}

/** The visitor's address, as the proxy in front of the app reports it. */
export async function clientIp(): Promise<string | null> {
  const reported = (await headers()).get(process.env.CLIENT_IP_HEADER || "x-forwarded-for");
  return reported?.split(",")[0].trim() || null;
}

export async function actorFor(user: CurrentUser): Promise<RecordActor> {
  return { id: user.id, name: user.fullName, permissions: user.permissions, ip: await clientIp() };
}
