import Link from "@/components/link";
import type { Metadata } from "next";
import { Plus, SearchX, UserCog } from "lucide-react";
import { can, getSettings, requireUser } from "@/server/auth";
import { listStaff, type StaffRow } from "@/server/services/staff";
import { PageHeader } from "@/components/page-header";
import { NoAccess } from "@/components/no-access";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Avatar } from "@/components/avatar";
import { EmptyState } from "@/components/empty-state";
import { Table, TBody, TD, TH, THead, TR } from "@/components/table";
import { Filters, SearchParamInput, SelectParam } from "@/components/url-filters";
import { formatDate, formatRelative } from "@/lib/dates";
import { employmentStatusMeta } from "@/lib/labels";
import { ROLE_LABELS, ROLES } from "@/lib/permissions";
import { EMPLOYMENT_STATUSES } from "@/lib/staff";
import { flatParams, readEnum, readParam } from "@/lib/search-params";

export const metadata: Metadata = { title: "Staff & Doctors" };

const FILTER_KEYS = ["q", "role", "status"];

export default async function StaffPage({ searchParams }: PageProps<"/staff">) {
  const user = await requireUser();
  if (!can(user, "staff.view")) return <NoAccess what="the staff directory" />;
  const [settings, sp] = await Promise.all([getSettings(), searchParams]);
  const rows = await listStaff({
    q: readParam(sp, "q")?.slice(0, 100),
    role: readEnum(sp, "role", ROLES),
    status: readEnum(sp, "status", EMPLOYMENT_STATUSES),
  });
  const manage = can(user, "staff.manage");
  const filtered = FILTER_KEYS.some((k) => flatParams(sp)[k]);

  return (
    <>
      <PageHeader
        title="Staff & Doctors"
        description="Everyone who works at the clinic, their roles and who can sign in."
        actions={
          manage && (
            <Button variant="brand" asChild>
              <Link href="/staff/new">
                <Plus /> Add staff member
              </Link>
            </Button>
          )
        }
      />

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:flex-wrap sm:items-center">
          <SearchParamInput placeholder="Name, designation, phone or email" />
          <Filters keys={FILTER_KEYS}>
            <SelectParam name="role" placeholder="Any role" options={ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] }))} className="sm:w-44" />
            <SelectParam name="status" placeholder="Any status" options={EMPLOYMENT_STATUSES.map((s) => ({ value: s, label: employmentStatusMeta[s].label }))} className="sm:w-40" />
          </Filters>
        </div>

        {rows.length === 0 ? (
          filtered ? (
            <EmptyState icon={SearchX} title="No staff match" description="Try a shorter search or fewer filters." />
          ) : (
            <EmptyState icon={UserCog} title="No staff yet" description="Dentists, receptionists and other staff appear here." />
          )
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Name</TH>
                <TH>Role</TH>
                <TH>Contact</TH>
                <TH>Joined</TH>
                <TH>Status</TH>
                {manage && <TH>Sign-in</TH>}
              </tr>
            </THead>
            <TBody>
              {rows.map((s) => (
                <TR key={s.id}>
                  <TD>
                    <Link href={`/staff/${s.id}`} className="flex items-center gap-3">
                      <Avatar name={s.fullName} size="sm" />
                      <span className="min-w-0">
                        <span className="flex items-center gap-2">
                          <span className="truncate font-medium group-hover:text-brand">{s.fullName}</span>
                          {s.isDentist && s.calendarColor && <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: s.calendarColor }} />}
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">{[s.designation, s.qualification].filter(Boolean).join(" · ") || (s.isDentist ? "Treats patients" : "—")}</span>
                      </span>
                    </Link>
                  </TD>
                  <TD className="whitespace-nowrap">
                    <Badge tone={s.role === "owner" ? "violet" : s.role === "dentist" ? "blue" : "neutral"}>{ROLE_LABELS[s.role]}</Badge>
                  </TD>
                  <TD className="max-w-64">
                    {s.phone || s.email ? (
                      <>
                        {s.phone && <span className="block whitespace-nowrap tabular-nums">{s.phone}</span>}
                        {s.email && <span className={s.phone ? "block truncate text-xs text-muted-foreground" : "block truncate"}>{s.email}</span>}
                      </>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TD>
                  <TD className="whitespace-nowrap text-muted-foreground">{s.joiningDate ? formatDate(s.joiningDate) : "—"}</TD>
                  <TD className="whitespace-nowrap">
                    <StatusBadge meta={employmentStatusMeta} value={s.employmentStatus} />
                  </TD>
                  {manage && <TD className="whitespace-nowrap">{signInState(s, settings.timezone)}</TD>}
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </>
  );
}

function signInState(s: StaffRow, timeZone: string) {
  if (!s.loginEnabled) return <span className="text-muted-foreground">No sign-in</span>;
  if (s.isLocked) return <Badge tone="red">Locked</Badge>;
  if (s.mustChangePassword) return <Badge tone="amber">Temporary password</Badge>;
  return (
    <span>
      Can sign in
      <span className="block text-xs text-muted-foreground">{s.lastLoginAt ? `Last sign-in ${formatRelative(s.lastLoginAt, timeZone)}` : "Never signed in"}</span>
    </span>
  );
}
