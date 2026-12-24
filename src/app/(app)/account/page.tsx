import type { Metadata } from "next";
import Link from "@/components/link";
import { notFound } from "next/navigation";
import { KeyRound, Monitor, Pencil } from "lucide-react";
import { can, currentSessionId, getSettings, requireUser } from "@/server/auth";
import { getStaffMember, listStaffSessions } from "@/server/services/staff";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { RolePermissionList } from "@/components/role-permissions";
import { formatDate, formatDateTime, formatRelative } from "@/lib/dates";
import { ROLE_LABELS } from "@/lib/permissions";
import { describeDevice } from "@/lib/staff";
import { SignOutOthersButton } from "./account-actions";

export const metadata: Metadata = { title: "My account" };

export default async function AccountPage() {
  const user = await requireUser();
  const settings = await getSettings();
  const [member, sessions, thisSession] = await Promise.all([getStaffMember(user.id), listStaffSessions(user.id, settings.sessionIdleMinutes), currentSessionId()]);
  if (!member) notFound();
  const tz = settings.timezone;
  const canEdit = can(user, "staff.manage") && (member.role !== "owner" || user.role === "owner");

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="My account" description="Your details, password and the devices you are signed in on." />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader>
              <div>
                <CardTitle>Your details</CardTitle>
                <CardDescription>{canEdit ? "As kept in Staff & Doctors." : "Ask the clinic owner to change these details."}</CardDescription>
              </div>
              {canEdit && (
                <Button variant="outline" size="sm" asChild>
                  <Link href={`/staff/${member.id}/edit`}>
                    <Pencil /> Edit
                  </Link>
                </Button>
              )}
            </CardHeader>
            <CardContent>
              <dl className="grid gap-4 text-[13px] sm:grid-cols-2">
                <Detail label="Name" value={member.fullName} />
                <Detail label="Role" value={ROLE_LABELS[member.role]} />
                <Detail label="Designation" value={member.designation} />
                <Detail label="Sign-in email" value={member.email} />
                <Detail label="Phone" value={member.phone} />
                <Detail label="Joined" value={member.joiningDate ? formatDate(member.joiningDate) : null} />
              </dl>
            </CardContent>
          </Card>

          <Card className="overflow-hidden">
            <CardHeader className="flex-wrap pb-4">
              <div>
                <CardTitle>Signed-in devices</CardTitle>
                <CardDescription>Sessions end after {settings.sessionIdleMinutes} minutes without activity.</CardDescription>
              </div>
              {sessions.length > 1 && <SignOutOthersButton />}
            </CardHeader>
            <ul className="divide-y divide-border border-t border-border">
              {sessions.map((s) => (
                <li key={s.id} className="flex items-start gap-3 px-5 py-3.5 sm:px-6">
                  <Monitor aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 text-[13px]">
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      {describeDevice(s.userAgent)}
                      {s.id === thisSession && <Badge tone="green">This device</Badge>}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {[s.ipAddress, `signed in ${formatDateTime(s.createdAt, tz)}`, `active ${formatRelative(s.lastActiveAt, tz)}`].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <div>
                <CardTitle>Password</CardTitle>
                <CardDescription>{member.passwordChangedAt ? `Last changed ${formatDateTime(member.passwordChangedAt, tz)}` : "Not changed since it was issued"}</CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <Button variant="outline" asChild>
                <Link href="/change-password">
                  <KeyRound /> Change password
                </Link>
              </Button>
              <p className="mt-3 text-xs text-muted-foreground">Changing it signs you out on every other device.</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div>
                <CardTitle>What you can do</CardTitle>
                <CardDescription>Given by your role, {ROLE_LABELS[member.role]}.</CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <RolePermissionList role={member.role} permissions={user.permissions} className="sm:grid-cols-1" />
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string | null }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 break-words font-medium">{value ?? <span className="font-normal text-muted-foreground">—</span>}</dd>
    </div>
  );
}
