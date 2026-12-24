import type { Metadata } from "next";
import Link from "@/components/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { can, getSettings, requireUser } from "@/server/auth";
import { getStaffMember } from "@/server/services/staff";
import { PageHeader } from "@/components/page-header";
import { NoAccess } from "@/components/no-access";
import { Alert } from "@/components/alert";
import { permissionsByRole, ROLES } from "@/lib/permissions";
import { StaffForm } from "../../staff-form";

export const metadata: Metadata = { title: "Edit staff member" };

export default async function EditStaffPage({ params }: PageProps<"/staff/[id]/edit">) {
  const user = await requireUser();
  if (!can(user, "staff.manage")) return <NoAccess what="staff management" />;
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [member, settings] = await Promise.all([getStaffMember(id), getSettings()]);
  if (!member) notFound();
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        eyebrow={
          <span className="flex items-center gap-1.5">
            <Link href="/staff" className="hover:text-foreground">
              Staff &amp; Doctors
            </Link>
            <span>/</span>
            <Link href={`/staff/${id}`} className="hover:text-foreground">
              {member.fullName}
            </Link>
          </span>
        }
        title={`Edit ${member.fullName}`}
        description="Changes are recorded in the audit log with the previous values. Sign-in is managed on the profile."
      />
      {member.role === "owner" && user.role !== "owner" ? (
        <Alert variant="warning" title="Owner account">Only the clinic owner can change an owner account.</Alert>
      ) : (
        <StaffForm
          mode="edit"
          defaults={{ ...member, employmentStatus: member.employmentStatus }}
          assignableRoles={ROLES.filter((r) => r !== "owner" || user.role === "owner")}
          rolePermissions={permissionsByRole(settings.rolePermissions)}
          self={member.id === user.id}
        />
      )}
    </div>
  );
}
