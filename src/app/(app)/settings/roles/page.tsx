import type { Metadata } from "next";
import { getSettings, requireUser } from "@/server/auth";
import { countSignInsByRole } from "@/server/services/settings";
import { LinkTabs } from "@/components/link-tabs";
import { NoAccess } from "@/components/no-access";
import { CONFIGURABLE_ROLES, permissionsForRole, ROLE_LABELS } from "@/lib/permissions";
import { readEnum } from "@/lib/search-params";
import { pluralize } from "@/lib/utils";
import { SettingsHeader } from "../settings-header";
import { RoleForm } from "./role-form";

export const metadata: Metadata = { title: "Roles & permissions" };

export default async function RolesPage({ searchParams }: PageProps<"/settings/roles">) {
  const user = await requireUser();
  // Only an owner: anyone else could give their own role more.
  if (user.role !== "owner") return <NoAccess what="roles and permissions" />;
  const [sp, settings, people] = await Promise.all([searchParams, getSettings(), countSignInsByRole()]);
  const role = readEnum(sp, "role", CONFIGURABLE_ROLES) ?? CONFIGURABLE_ROLES[0];
  const permissions = [...permissionsForRole(role, settings.rolePermissions)];
  return (
    <div className="mx-auto max-w-5xl">
      <SettingsHeader
        title="Roles & permissions"
        description={`What people can see and do, by role. As ${ROLE_LABELS.owner} you can do everything, and that cannot be changed.`}
      />
      <LinkTabs active={role} className="mb-6" tabs={CONFIGURABLE_ROLES.map((r) => ({ key: r, label: ROLE_LABELS[r], href: `/settings/roles?role=${r}` }))} />
      <RoleForm key={`${role}:${permissions.join()}`} role={role} permissions={permissions} people={pluralize(people[role] ?? 0, "person", "people")} />
    </div>
  );
}
