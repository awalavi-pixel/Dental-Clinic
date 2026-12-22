import Link from "next/link";
import type { Metadata } from "next";
import { CalendarDays, CalendarPlus, CalendarX2 } from "lucide-react";
import { can, getSettings, requireUser } from "@/server/auth";
import { APPOINTMENTS_PAGE_SIZE, listAppointments, listBookableDentists } from "@/server/services/appointments";
import { PageHeader } from "@/components/page-header";
import { NoAccess } from "@/components/no-access";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { Avatar } from "@/components/avatar";
import { EmptyState } from "@/components/empty-state";
import { LinkTabs } from "@/components/link-tabs";
import { Pagination } from "@/components/pagination";
import { Table, TBody, TD, TH, THead, TR } from "@/components/table";
import { ClearFilters, DateParam, SearchParamInput, SelectParam } from "@/components/url-filters";
import { APPOINTMENT_FILTERS, APPOINTMENT_STATUSES } from "@/lib/appointments";
import { appointmentSourceLabels, appointmentStatusMeta } from "@/lib/labels";
import { addDays, formatClock, formatDate, startOfWeek, toZoned } from "@/lib/dates";
import { flatParams, readDate, readEnum, readPage, readParam, readUuid } from "@/lib/search-params";
import { AppointmentRowMenu } from "./appointment-actions";

export const metadata: Metadata = { title: "Appointments" };

const PRESETS = ["today", "tomorrow", "week", "upcoming", "past"] as const;
type Preset = (typeof PRESETS)[number];

function presetRange(preset: Preset, today: string): { from: string; to: string; label: string } {
  switch (preset) {
    case "today":
      return { from: today, to: today, label: "Today" };
    case "tomorrow":
      return { from: addDays(today, 1), to: addDays(today, 1), label: "Tomorrow" };
    case "week":
      return { from: startOfWeek(today), to: addDays(startOfWeek(today), 6), label: "This week" };
    case "upcoming":
      return { from: today, to: addDays(today, 30), label: "Next 30 days" };
    case "past":
      return { from: addDays(today, -30), to: addDays(today, -1), label: "Past 30 days" };
  }
}

export default async function AppointmentsPage({ searchParams }: PageProps<"/appointments">) {
  const user = await requireUser();
  if (!can(user, "appointments.view")) return <NoAccess what="appointments" />;
  const [settings, sp, dentists] = await Promise.all([getSettings(), searchParams, listBookableDentists()]);
  const tz = settings.timezone;
  const now = new Date();
  const today = toZoned(now, tz).date;

  const customFrom = readDate(sp, "from");
  const customTo = readDate(sp, "to");
  const preset = customFrom || customTo ? null : (readEnum(sp, "range", PRESETS) ?? "today");
  const range = preset ? presetRange(preset, today) : { from: customFrom ?? customTo!, to: customTo ?? customFrom!, label: "Custom" };
  const [from, to] = range.from <= range.to ? [range.from, range.to] : [range.to, range.from];
  const page = readPage(sp);
  const { rows, total } = await listAppointments(
    {
      from,
      to,
      dentistId: readUuid(sp, "dentist"),
      status: readEnum(sp, "status", APPOINTMENT_FILTERS),
      q: readParam(sp, "q")?.slice(0, 100),
      page,
    },
    { permissions: user.permissions, today, timeZone: tz },
  );
  const params = flatParams(sp);
  const keep = new URLSearchParams(Object.entries({ dentist: params.dentist, status: params.status, q: params.q }).filter(([, v]) => v) as [string, string][]);
  const tabHref = (p: Preset) => {
    const q = new URLSearchParams(keep);
    if (p !== "today") q.set("range", p);
    const s = q.toString();
    return s ? `/appointments?${s}` : "/appointments";
  };
  const canManage = can(user, "appointments.manage");
  const multiDay = from !== to;

  return (
    <>
      <PageHeader
        title="Appointments"
        description={`${range.label}: ${from === to ? formatDate(from, "long") : `${formatDate(from)} – ${formatDate(to)}`}`}
        actions={
          <>
            <Button variant="outline" asChild>
              <Link href="/calendar">
                <CalendarDays /> Calendar
              </Link>
            </Button>
            {canManage && (
              <Button variant="brand" asChild>
                <Link href="/appointments/new">
                  <CalendarPlus /> Book appointment
                </Link>
              </Button>
            )}
          </>
        }
      />
      <Card className="overflow-hidden">
        <div className="px-4 pt-2">
          <LinkTabs
            active={preset ?? "custom"}
            tabs={PRESETS.map((p) => ({ key: p, label: presetRange(p, today).label, href: tabHref(p) }))}
          />
        </div>
        <div className="flex flex-col gap-3 border-b border-border p-4">
          <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
            <SearchParamInput placeholder="Patient name, ID or phone" className="lg:max-w-sm" />
            <div className="flex flex-wrap items-center gap-2">
              <SelectParam name="dentist" placeholder="All dentists" options={dentists.map((d) => ({ value: d.id, label: d.fullName }))} />
              <SelectParam name="status" placeholder="All statuses" options={[{ value: "open", label: "Still open" }, ...APPOINTMENT_STATUSES.map((s) => ({ value: s, label: appointmentStatusMeta[s].label }))]} />
              <DateParam name="from" label="From" />
              <DateParam name="to" label="to" />
              <ClearFilters keys={["q", "dentist", "status", "from", "to"]} />
            </div>
          </div>
        </div>
        {rows.length === 0 ? (
          <EmptyState
            icon={CalendarX2}
            title="No appointments"
            description="Nothing is booked for this period with the current filters."
            action={
              canManage && (
                <Button variant="brand" asChild>
                  <Link href="/appointments/new">
                    <CalendarPlus /> Book appointment
                  </Link>
                </Button>
              )
            }
          />
        ) : (
          <>
            <Table>
              <THead>
                <tr>
                  <TH>Time</TH>
                  <TH>Patient</TH>
                  <TH>Treatment</TH>
                  <TH>Dentist</TH>
                  <TH>Status</TH>
                  <TH>Booked via</TH>
                  {canManage && <TH className="w-10" />}
                </tr>
              </THead>
              <TBody>
                {rows.map((a) => {
                  const start = toZoned(a.startsAt, tz);
                  const end = toZoned(a.endsAt, tz);
                  return (
                    <TR key={a.id}>
                      <TD className="whitespace-nowrap">
                        <Link href={`/appointments/${a.id}`} className="block">
                          {multiDay && <span className="block text-xs text-muted-foreground">{formatDate(start.date, "day")}</span>}
                          <span className="font-medium tabular-nums">{formatClock(start.time)}</span>
                          <span className="text-muted-foreground tabular-nums"> – {formatClock(end.time)}</span>
                        </Link>
                      </TD>
                      <TD>
                        <Link href={`/appointments/${a.id}`} className="flex items-center gap-3">
                          <Avatar name={a.patientName} size="sm" />
                          <span className="min-w-0">
                            <span className="block truncate font-medium group-hover:text-brand">{a.patientName}</span>
                            <span className="block text-xs text-muted-foreground">
                              <span className="font-mono">{a.patientCode}</span> · {a.patientPhone}
                            </span>
                          </span>
                        </Link>
                      </TD>
                      <TD className="text-muted-foreground">{a.treatmentName ?? "Consultation"}</TD>
                      <TD className="whitespace-nowrap">
                        <span className="inline-flex items-center gap-2">
                          <span className="size-2 rounded-full" style={{ backgroundColor: a.dentistColor ?? undefined }} />
                          {a.dentistName}
                        </span>
                      </TD>
                      <TD>
                        <StatusBadge meta={appointmentStatusMeta} value={a.status} />
                      </TD>
                      <TD className="whitespace-nowrap text-muted-foreground">{appointmentSourceLabels[a.source] ?? a.source}</TD>
                      {canManage && (
                        <TD>
                          <AppointmentRowMenu
                            appointment={{
                              id: a.id,
                              status: a.status,
                              dentistId: a.dentistId,
                              date: start.date,
                              time: start.time,
                              durationMinutes: Math.round((a.endsAt.getTime() - a.startsAt.getTime()) / 60_000),
                              started: a.startsAt <= now,
                              future: start.date > today,
                            }}
                          />
                        </TD>
                      )}
                    </TR>
                  );
                })}
              </TBody>
            </Table>
            <Pagination page={page} pageSize={APPOINTMENTS_PAGE_SIZE} total={total} params={params} basePath="/appointments" />
          </>
        )}
      </Card>
    </>
  );
}
