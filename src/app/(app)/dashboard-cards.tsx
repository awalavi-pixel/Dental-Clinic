import Link from "next/link";
import { ArrowRight, CalendarPlus, CalendarX2, History, Stethoscope, TriangleAlert, UserRound } from "lucide-react";
import { can, type CurrentUser } from "@/server/auth";
import type { AppointmentRow } from "@/server/services/appointments";
import type { PatientRecord, PatientStats } from "@/server/services/patients";
import type { listRecentActivity } from "@/server/services/audit";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/badge";
import { Avatar } from "@/components/avatar";
import { EmptyState } from "@/components/empty-state";
import { RankedBars, type RankedItem } from "@/components/charts/ranked-bars";
import { HeroTooth } from "@/components/hero-tooth";
import { auditHref } from "@/lib/audit";
import { ageOn, formatClock, formatDate, formatRelative, toZoned } from "@/lib/dates";
import { appointmentStatusMeta, genderLabels } from "@/lib/labels";
import { formatMoney, money } from "@/lib/money";
import { QUICK_ACTIONS } from "@/lib/quick-actions";
import { cn, pluralize } from "@/lib/utils";

/* ------------------------------------------------------------------- hero */

export function Hero({ greeting, date, summary, tagline }: { greeting: string; date: string; summary: string | null; tagline: string | null }) {
  return (
    <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#14283f] via-[#173459] to-[#1f4b7d] text-white shadow-card dark:border dark:border-border dark:from-[#0e1829] dark:via-[#0f1f37] dark:to-[#12294a]">
      <div className="grid items-center gap-4 px-6 py-7 sm:px-8 lg:grid-cols-[minmax(0,1fr)_240px] lg:py-6">
        <div className="min-w-0">
          <p className="text-[13px] text-white/65">{formatDate(date, "long")}</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-[28px]">
            Welcome back, {greeting} <span aria-hidden>👋</span>
          </h1>
          {summary && <p className="mt-2 max-w-xl text-sm text-white/80">{summary}</p>}
          {tagline && <p className="mt-4 text-xs font-medium uppercase tracking-[0.14em] text-sky-200/80">{tagline}</p>}
        </div>
        <HeroTooth className="hidden lg:block" />
      </div>
    </section>
  );
}

/* --------------------------------------------------------- today's schedule */

export function TodaySchedule({ rows, timeZone, canBook }: { rows: AppointmentRow[]; timeZone: string; canBook: boolean }) {
  const shown = rows.slice(0, 8);
  return (
    <Card>
      <CardHeader className="pb-4">
        <div>
          <CardTitle>Today&apos;s schedule</CardTitle>
          <CardDescription>{rows.length ? pluralize(rows.length, "appointment") : "Nothing booked yet"}</CardDescription>
        </div>
        <Button variant="ghost" size="sm" asChild>
          <Link href="/calendar">
            Calendar <ArrowRight />
          </Link>
        </Button>
      </CardHeader>
      {rows.length === 0 ? (
        <EmptyState
          compact
          icon={CalendarX2}
          title="No appointments today"
          description="Bookings for today will appear here."
          action={
            canBook && (
              <Button variant="brand" size="sm" asChild>
                <Link href="/appointments/new">
                  <CalendarPlus /> Book appointment
                </Link>
              </Button>
            )
          }
        />
      ) : (
        <ul className="border-t border-border">
          {shown.map((a) => (
            <li key={a.id} className="border-b border-border last:border-0">
              <Link href={`/appointments/${a.id}`} className="flex items-center gap-3 px-5 py-3 transition-colors hover:bg-accent/50">
                <span className="w-[68px] shrink-0 text-[13px] font-medium tabular-nums">{formatClock(toZoned(a.startsAt, timeZone).time)}</span>
                <Avatar name={a.patientName} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{a.patientName}</span>
                  <span className="block truncate text-xs text-muted-foreground">{a.treatmentName ?? "Consultation"}</span>
                </span>
                <span className="hidden shrink-0 items-center gap-2 text-xs text-muted-foreground md:inline-flex">
                  <span className="size-2 rounded-full" style={{ backgroundColor: a.dentistColor ?? undefined }} />
                  {a.dentistName}
                </span>
                <StatusBadge meta={appointmentStatusMeta} value={a.status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {rows.length > shown.length && (
        <CardFooter>
          <Link href="/appointments" className="text-[13px] font-medium text-brand hover:underline">
            View all {rows.length} appointments
          </Link>
        </CardFooter>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------- next patient */

export type NextPatient = { appointment: AppointmentRow; patient: PatientRecord; stats: PatientStats };

export function NextPatientCard({ next, user, timeZone, currency, today }: { next: NextPatient | null; user: CurrentUser; timeZone: string; currency: string; today: string }) {
  if (!next) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Next patient</CardTitle>
        </CardHeader>
        <EmptyState compact icon={UserRound} title="No one else is expected today" description="Patients who arrive or are booked later today will show here." />
      </Card>
    );
  }
  const { appointment: a, patient: p, stats } = next;
  const age = p.dateOfBirth ? ageOn(p.dateOfBirth, today) : null;
  const hasAlert = !!(p.medical?.medicalAlerts || p.medical?.allergies);
  const photo = p.photoKey ? `/patients/${p.id}/photo?v=${p.updatedAt.getTime()}` : null;
  const outstanding = money(stats.outstanding);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Next patient</CardTitle>
        <StatusBadge meta={appointmentStatusMeta} value={a.status} />
      </CardHeader>
      <CardContent>
        <div className="flex items-center gap-3">
          <Avatar name={p.fullName} size="lg" photo={photo} />
          <div className="min-w-0">
            <p className="truncate font-semibold">{p.fullName}</p>
            <p className="truncate text-xs text-muted-foreground">
              <span className="font-mono">{p.patientCode}</span>
              {age !== null && ` · ${p.dobEstimated ? "~" : ""}${age} yrs`}
              {p.gender && ` · ${genderLabels[p.gender]}`}
            </p>
          </div>
        </div>
        {hasAlert && (
          <p className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-red-50 px-2 py-1 text-xs font-medium text-red-700 dark:bg-red-500/10 dark:text-red-300">
            <TriangleAlert className="size-3.5" /> Medical alert on file
          </p>
        )}
        <dl className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-[13px]">
          <dt className="text-muted-foreground">Time</dt>
          <dd className="tabular-nums">
            {formatClock(toZoned(a.startsAt, timeZone).time)} – {formatClock(toZoned(a.endsAt, timeZone).time)}
          </dd>
          <dt className="text-muted-foreground">For</dt>
          <dd className="truncate">{a.treatmentName ?? "Consultation"}</dd>
          <dt className="text-muted-foreground">Dentist</dt>
          <dd className="truncate">{a.dentistName}</dd>
          <dt className="text-muted-foreground">Phone</dt>
          <dd>{p.phone}</dd>
          <dt className="text-muted-foreground">Last visit</dt>
          <dd>{stats.lastVisit ? `${formatDate(stats.lastVisit)} · ${pluralize(stats.totalVisits, "visit")}` : "First visit"}</dd>
          {can(user, "billing.view") && (
            <>
              <dt className="text-muted-foreground">Balance</dt>
              <dd className={cn("tabular-nums", outstanding.greaterThan(0) && "font-medium text-danger")}>{outstanding.greaterThan(0) ? `${formatMoney(outstanding, currency)} due` : "Nothing due"}</dd>
            </>
          )}
        </dl>
      </CardContent>
      <CardFooter className="flex-wrap">
        <Button variant="outline" size="sm" asChild>
          <Link href={`/patients/${p.id}`}>Open patient file</Link>
        </Button>
        <Button variant="ghost" size="sm" asChild>
          <Link href={`/appointments/${a.id}`}>Appointment</Link>
        </Button>
      </CardFooter>
    </Card>
  );
}

/* ------------------------------------------------------------ quick actions */

export function QuickActionsCard({ user }: { user: CurrentUser }) {
  const actions = QUICK_ACTIONS.filter((a) => can(user, a.permission));
  if (!actions.length) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Quick actions</CardTitle>
      </CardHeader>
      <CardContent className="pt-3">
        <ul className="space-y-1.5">
          {actions.map((a) => (
            <li key={a.href}>
              <Link href={a.href} className="group flex items-center gap-3 rounded-lg border border-border px-3 py-2 text-[13px] font-medium transition-colors hover:border-brand/40 hover:bg-brand-soft">
                <span className="grid size-7 shrink-0 place-items-center rounded-md bg-brand-soft text-brand">
                  <a.icon className="size-4" />
                </span>
                <span className="min-w-0 flex-1 truncate">{a.label}</span>
                <ArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
              </Link>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

/* --------------------------------------------------------- treatments mix */

export function TreatmentsByCategoryCard({ items, total }: { items: RankedItem[]; total: number }) {
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Treatments by category</CardTitle>
          <CardDescription>Last 30 days · {pluralize(total, "treatment")}</CardDescription>
        </div>
        <Stethoscope className="size-4 text-muted-foreground" />
      </CardHeader>
      <CardContent>
        {items.length ? (
          <RankedBars items={items} />
        ) : (
          <p className="py-6 text-center text-[13px] text-muted-foreground">No treatments recorded in the last 30 days.</p>
        )}
      </CardContent>
    </Card>
  );
}

/* --------------------------------------------------------- recent activity */

type ActivityEntry = Awaited<ReturnType<typeof listRecentActivity>>[number];

export function RecentActivityCard({ entries, timeZone, now }: { entries: ActivityEntry[]; timeZone: string; now: Date }) {
  return (
    <Card>
      <CardHeader className="pb-4">
        <div>
          <CardTitle>Recent activity</CardTitle>
          <CardDescription>Latest changes across the clinic</CardDescription>
        </div>
        <History className="size-4 text-muted-foreground" />
      </CardHeader>
      {entries.length === 0 ? (
        <p className="border-t border-border px-5 py-8 text-center text-[13px] text-muted-foreground">Nothing has been recorded yet.</p>
      ) : (
        <ul className="border-t border-border">
          {entries.map((e) => {
            const href = auditHref(e);
            const body = (
              <>
                <Avatar name={e.staffName ?? "System"} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 text-[13px]">{e.summary}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {e.staffName ?? "System"} · {formatRelative(e.at, timeZone, now)}
                  </span>
                </span>
              </>
            );
            return (
              <li key={e.id} className="border-b border-border last:border-0">
                {href ? (
                  <Link href={href} className="flex items-start gap-3 px-5 py-3 transition-colors hover:bg-accent/50">
                    {body}
                  </Link>
                ) : (
                  <div className="flex items-start gap-3 px-5 py-3">{body}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

