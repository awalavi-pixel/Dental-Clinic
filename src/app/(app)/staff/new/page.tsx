import type { Metadata } from "next";
import Link from "@/components/link";
import { can, getSettings, requireUser } from "@/server/auth";
import { PageHeader } from "@/components/page-header";
import { NoAccess } from "@/components/no-access";
import { permissionsByRole, ROLES } from "@/lib/permissions";
import { StaffForm } from "../staff-form";

export const metadata: Metadata = { title: "Add staff member" };

export default async function NewStaffPage() {
  const user = await requireUser();
  if (!can(user, "staff.manage")) return <NoAccess what="staff management" />;
  const settings = await getSettings();
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        eyebrow={
          <Link href="/staff" className="hover:text-foreground">
            Staff &amp; Doctors
          </Link>
        }
        title="Add staff member"
        description="Staff records are never deleted: when someone leaves, make them inactive."
      />
      <StaffForm
        mode="create"
        defaults={{}}
        assignableRoles={ROLES.filter((r) => r !== "owner" || user.role === "owner")}
        rolePermissions={permissionsByRole(settings.rolePermissions)}
        self={false}
      />
    </div>
  );
}
