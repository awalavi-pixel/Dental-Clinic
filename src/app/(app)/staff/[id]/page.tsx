import type { Metadata } from "next";
import Link from "@/components/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { CalendarDays, History, Pencil } from "lucide-react";
import { can, getSettings, requireUser } from "@/server/auth";
import { listStaffActivity } from "@/server/services/audit";
import { countUpcomingAppointments, getStaffMember } from "@/server/services/staff";
import { db } from "@/lib/db";
import { NoAccess } from "@/components/no-access";
import { Alert } from "@/components/alert";
import { Avatar } from "@/components/avatar";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/empty-state";
import { RolePermissionList } from "@/components/role-permissions";
import { formatDate, formatDateTime, toZoned } from "@/lib/dates";
import { employmentStatusMeta } from "@/lib/labels";
import { permissionsForRole, ROLE_LABELS } from "@/lib/permissions";
import { CALENDAR_COLOR_NAMES, CALENDAR_COLORS } from "@/lib/staff";
import { SignInControls } from "../staff-actions";

export async function generateMetadata({ params }: PageProps<"/staff/[id]">): Promise<Metadata> {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return { title: "Staff member" };
  const user = await requireUser();
  if (!can(user, "staff.view")) return { title: "Staff member" };
  const member = await getStaffMember(id);
  return { title: member ? member.fullName : "Staff member" };
}

export default async function StaffProfilePage({ params }: PageProps<"/staff/[id]">) {
  const user = await requireUser();
  if (!can(user, "staff.view")) return <NoAccess what="the staff directory" />;
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [member, settings] = await Promise.all([getStaffMember(id), getSettings()]);
  if (!member) notFound();

  const self = member.id === user.id;
  const manage = can(user, "staff.manage");
  // Owner accounts are managed by an owner only.
  const canEdit = manage && (member.role !== "owner" || user.role === "owner");
  const [activity, upcoming] = await Promise.all([
    can(user, "audit.view") ? listStaffActivity(id, user, 30) : null,
    member.isDentist && can(user, "appointments.view") ? countUpcomingAppointments(db, id) : null,
  ]);
  const tz = settings.timezone;
  const inactive = member.employmentStatus === "inactive";
  const colorName = CALENDAR_COLORS.find((c) => c === member.calendarColor);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {inactive && (
        <Alert variant="warning" title="Inactive">
          {member.fullName} cannot sign in and is left out of dentist lists. Their past records keep their name.
        </Alert>
      )}
      <section className="rounded-2xl border border-border bg-card shadow-card">
        <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-start sm:justify-between sm:p-6">
          <div className="flex min-w-0 items-center gap-4">
            <Avatar name={member.fullName} size="lg" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-[22px] font-semibold tracking-tight">{member.fullName}</h1>
                <Badge tone={member.role === "owner" ? "violet" : member.role === "dentist" ? "blue" : "neutral"}>{ROLE_LABELS[member.role]}</Badge>
                <StatusBadge meta={employmentStatusMeta} value={member.employmentStatus} />
                {self && <Badge tone="cyan">You</Badge>}
              </div>
              <p className="mt-1 text-[13px] text-muted-foreground">{[member.designation, member.qualification].filter(Boolean).join(" · ") || "No designation"}</p>
            </div>
          </div>
          {canEdit && (
            <Button variant="outline" asChild>
              <Link href={`/staff/${id}/edit`}>
                <Pencil /> Edit
              </Link>
            </Button>
          )}
        </div>
        <dl className="grid grid-cols-1 gap-px overflow-hidden rounded-b-2xl border-t border-border bg-border sm:grid-cols-3 [&>div]:bg-card [&>div]:px-5 [&>div]:py-4 sm:[&>div]:px-6">
          <Detail label="Phone" value={member.phone} />
          <Detail label="Email" value={member.email} />
          <Detail label="Joined" value={member.joiningDate ? formatDate(member.joiningDate) : null} />
        </dl>
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {member.isDentist && (
            <Card>
              <CardHeader>
                <div>
                  <CardTitle>Dentist profile</CardTitle>
                  <CardDescription>{member.acceptingAppointments ? "Accepting new appointments" : "Not accepting new appointments"}</CardDescription>
                </div>
                {upcoming !== null && (
                  <Button variant="outline" size="sm" asChild>
                    <Link href={`/appointments?range=upcoming&dentist=${id}`}>
                      <CalendarDays /> {upcoming} upcoming
                    </Link>
                  </Button>
                )}
              </CardHeader>
              <CardContent>
                <dl className="grid gap-4 text-[13px] sm:grid-cols-2">
                  <Detail label="Qualification" value={member.qualification} />
                  <Detail label="Specialisation" value={member.specialization} />
                  <Detail label="PMDC registration no." value={member.registrationNumber} />
                  <div>
                    <dt className="text-xs text-muted-foreground">Calendar colour</dt>
                    <dd className="mt-1 flex items-center gap-2 font-medium">
                      {member.calendarColor && <span aria-hidden className="size-3 rounded-full" style={{ backgroundColor: member.calendarColor }} />}
                      {colorName ? CALENDAR_COLOR_NAMES[colorName] : (member.calendarColor ?? "—")}
                    </dd>
                  </div>
                </dl>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <div>
                <CardTitle>What a {ROLE_LABELS[member.role]} can do</CardTitle>
                <CardDescription>
                  {member.role === "owner" ? "The owner role always has every permission." : "Set per role. The owner can change it in Settings → Roles & permissions."}
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <RolePermissionList role={member.role} permissions={[...permissionsForRole(member.role, settings.rolePermissions)]} />
            </CardContent>
          </Card>

          {activity && (
            <Card className="overflow-hidden">
              <CardHeader className="pb-4">
                <div>
                  <CardTitle>Recent activity</CardTitle>
                  <CardDescription>What {self ? "you" : member.fullName} opened or changed, newest first.</CardDescription>
                </div>
                <Link href={`/settings/audit?staff=${id}`} className="shrink-0 text-[13px] font-medium text-brand hover:underline">
                  Audit log
                </Link>
              </CardHeader>
              {activity.length === 0 ? (
                <EmptyState icon={History} title="No activity yet" description="Sign-ins, records opened and changes made appear here." />
              ) : (
                <ol className="divide-y divide-border border-t border-border">
                  {activity.map((a) => (
                    <li key={a.id} className="flex flex-col gap-0.5 px-5 py-3 text-[13px] sm:flex-row sm:items-baseline sm:gap-4 sm:px-6">
                      <time className="shrink-0 text-xs tabular-nums text-muted-foreground sm:w-36">{formatDateTime(a.at, tz)}</time>
                      <span className="min-w-0 break-words">
                        {a.summary}
                        {a.patientId && can(user, "patients.view") && (
                          <Link href={`/patients/${a.patientId}`} className="ml-1.5 text-brand hover:underline">
                            Patient file
                          </Link>
                        )}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </Card>
          )}
        </div>

        <div className="space-y-6">
          {manage && (
            <Card>
              <CardHeader>
                <div>
                  <CardTitle>Sign-in</CardTitle>
                  <CardDescription>{member.loginEnabled ? `Signs in with ${member.email}` : "Cannot sign in"}</CardDescription>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                {member.loginEnabled && (
                  <dl className="space-y-3 text-[13px]">
                    <Detail label="Last sign-in" value={member.lastLoginAt ? formatDateTime(member.lastLoginAt, tz) : "Never"} />
                    <Detail
                      label="Password"
                      value={member.mustChangePassword ? "Temporary: they choose their own at next sign-in" : member.passwordChangedAt ? `Changed ${formatDateTime(member.passwordChangedAt, tz)}` : "Set"}
                    />
                    {member.isLocked && <Detail label="Locked" value={`Until ${formatDateTime(member.lockedUntil, tz)}, after repeated failed sign-ins. Resetting the password unlocks it.`} />}
                  </dl>
                )}
                {canEdit ? (
                  <>
                    <SignInControls id={id} name={member.fullName} email={member.email} loginEnabled={member.loginEnabled} inactive={inactive} self={self} />
                    {!member.loginEnabled && !member.email && <p className="text-xs text-muted-foreground">Add an email address first: it is the sign-in name.</p>}
                    {!member.loginEnabled && member.email && inactive && <p className="text-xs text-muted-foreground">Make the account active first.</p>}
                  </>
                ) : (
                  <p className="text-xs text-muted-foreground">Only the clinic owner can change an owner&apos;s sign-in.</p>
                )}
              </CardContent>
            </Card>
          )}

          {manage && member.notes && (
            <Card>
              <CardHeader>
                <CardTitle>Internal notes</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="whitespace-pre-line text-[13px]">{member.notes}</p>
              </CardContent>
            </Card>
          )}

          <p className="px-1 text-xs text-muted-foreground">Added {formatDate(toZoned(member.createdAt, tz).date)}</p>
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
