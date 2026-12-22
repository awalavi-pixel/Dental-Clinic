import Link from "next/link";
import { ArrowRight, BellRing, CalendarPlus, CalendarX2, CircleCheck, ListChecks, Stethoscope, TriangleAlert, UserRound, Wallet } from "lucide-react";
import { can, type CurrentUser } from "@/server/auth";
import type { AppointmentRow } from "@/server/services/appointments";
import { listRecentActivity } from "@/server/services/audit";
import { listOutstanding, listRecentPayments } from "@/server/services/billing-reads";
import { treatmentsPerformed } from "@/server/services/clinic-analytics";
import { listFollowUps } from "@/server/services/followups";
import { listNewestPatients, type PatientRecord, type PatientStats } from "@/server/services/patients";
import type { ClinicSettings } from "@/server/services/settings";
import { listPendingTasks } from "@/server/services/tasks";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Avatar } from "@/components/avatar";
import { EmptyState } from "@/components/empty-state";
import { RankedBars } from "@/components/charts/ranked-bars";
import { HeroTooth } from "@/components/hero-tooth";
import { canOpenPage } from "@/components/layout/nav-items";
import { scheduleWindow } from "@/lib/appointments";
import { auditHref } from "@/lib/audit";
import { addDays, ageOn, formatClock, formatDate, formatRelative, toZoned, type DateString } from "@/lib/dates";
import { appointmentStatusMeta, genderLabels, paymentMethodLabels, registrationSourceLabels } from "@/lib/labels";
import { formatMoney, formatNumber, money } from "@/lib/money";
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

const SCHEDULE_ROWS = 8;

export function TodaySchedule({ rows, timeZone, canBook }: { rows: AppointmentRow[]; timeZone: string; canBook: boolean }) {
  const shown = scheduleWindow(rows, SCHEDULE_ROWS);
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
          {shown.map((a) => {
            const lost = a.status === "cancelled" || a.status === "no_show";
            return (
              // The patient's name links to the appointment and covers the row; the phone number stays its own link.
              <li
                key={a.id}
                className="relative grid grid-cols-[64px_minmax(0,1fr)_auto] items-center gap-x-3 border-b border-border px-5 py-3 transition-colors last:border-0 hover:bg-accent/50 lg:grid-cols-[68px_minmax(0,1.3fr)_minmax(0,1fr)_7rem]"
              >
                <span className={cn("text-[13px] font-medium tabular-nums", lost && "text-muted-foreground line-through")}>{formatClock(toZoned(a.startsAt, timeZone).time)}</span>
                <span className="flex min-w-0 items-center gap-3">
                  <Avatar name={a.patientName} size="sm" className="hidden sm:grid" />
                  <span className="min-w-0">
                    <Link href={`/appointments/${a.id}`} className="block truncate text-sm font-medium after:absolute after:inset-0">
                      {a.patientName}
                    </Link>
                    <span className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
                      <span className="font-mono">{a.patientCode}</span>
                      <a href={`tel:${a.patientPhone}`} className="relative z-10 whitespace-nowrap hover:text-brand hover:underline">
                        {a.patientPhone}
                      </a>
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-muted-foreground lg:hidden">
                      {a.treatmentName ?? "Consultation"}, {a.dentistName}
                    </span>
                  </span>
                </span>
                <span className="hidden min-w-0 lg:block">
                  <span className="block truncate text-[13px]">{a.treatmentName ?? "Consultation"}</span>
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: a.dentistColor ?? undefined }} />
                    <span className="truncate">{a.dentistName}</span>
                  </span>
                </span>
                <span className="justify-self-end">
                  <StatusBadge meta={appointmentStatusMeta} value={a.status} />
                </span>
              </li>
            );
          })}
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

/* ----------------------------------------------------------- pending tasks */

export async function PendingTasksCard({ user, settings, today }: { user: CurrentUser; settings: ClinicSettings; today: DateString }) {
  const tasks = await listPendingTasks(user.permissions, settings, today);
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Pending tasks</CardTitle>
          <CardDescription>{tasks.length ? "Waiting for someone to act" : "Up to date"}</CardDescription>
        </div>
        <ListChecks className="size-4 text-muted-foreground" />
      </CardHeader>
      {tasks.length === 0 ? (
        <EmptyState compact icon={CircleCheck} title="Nothing is waiting" description="Follow-ups, unfinished appointments, stock and unpaid invoices that need attention will show here." />
      ) : (
        <ul className="mt-4 border-t border-border">
          {tasks.map((t) => (
            <li key={t.key} className="border-b border-border last:border-0">
              <Link href={t.href} className="flex items-center gap-3 px-5 py-2.5 transition-colors hover:bg-accent/50">
                <span
                  className={cn(
                    "grid h-7 min-w-7 shrink-0 place-items-center rounded-md px-1.5 text-[13px] font-semibold tabular-nums",
                    t.urgent ? "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300" : "bg-muted text-foreground",
                  )}
                >
                  {t.count}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-medium">{t.label}</span>
                  <span className="block text-xs text-muted-foreground">{t.detail}</span>
                </span>
                {t.urgent && <TriangleAlert className="size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-label="Urgent" />}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ recent */

function ListLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <CardFooter>
      <Link href={href} className="inline-flex items-center gap-1 text-[13px] font-medium text-brand hover:underline">
        {children} <ArrowRight className="size-3.5" />
      </Link>
    </CardFooter>
  );
}

function EmptyLine({ children }: { children: React.ReactNode }) {
  return <p className="border-t border-border px-5 py-8 text-center text-[13px] text-muted-foreground">{children}</p>;
}

/** One line of a dashboard list: opens its record when there is one to open. */
function Row({ href, children }: { href: string | null; children: React.ReactNode }) {
  const className = "flex items-center gap-3 px-5 py-3";
  return (
    <li className="border-b border-border last:border-0">
      {href ? (
        <Link href={href} className={cn(className, "transition-colors hover:bg-accent/50")}>
          {children}
        </Link>
      ) : (
        <div className={className}>{children}</div>
      )}
    </li>
  );
}

const RECENT = 6;

/** The latest payments, registrations and changes, each on its own tab for the roles that may see them. */
export async function RecentCard({ user, settings, now }: { user: CurrentUser; settings: ClinicSettings; now: Date }) {
  const { currency, timezone } = settings;
  const [payments, patients, activity] = await Promise.all([
    can(user, "billing.view") ? listRecentPayments(RECENT) : null,
    can(user, "patients.view") ? listNewestPatients(RECENT) : null,
    can(user, "audit.view") ? listRecentActivity(user.permissions, RECENT) : null,
  ]);
  const tabs = [
    payments && {
      key: "payments",
      label: "Payments",
      content: (
        <>
          {payments.length === 0 && <EmptyLine>No payments have been received yet.</EmptyLine>}
          <ul className={cn(payments.length > 0 && "border-t border-border")}>
            {payments.map((p) => (
              <Row key={p.id} href={`/billing/invoices/${p.invoiceId}`}>
                <Avatar name={p.patientName} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{p.patientName}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {p.receiptNumber}, {paymentMethodLabels[p.method]}, {formatRelative(p.paidAt, timezone, now)}
                  </span>
                </span>
                {p.status === "void" && <Badge tone="neutral">Void</Badge>}
                <span className={cn("whitespace-nowrap text-sm font-semibold tabular-nums", p.status === "void" && "font-normal text-muted-foreground line-through")}>{formatMoney(p.amount, currency)}</span>
              </Row>
            ))}
          </ul>
          <ListLink href="/billing?tab=payments">All payments</ListLink>
        </>
      ),
    },
    patients && {
      key: "patients",
      label: "New patients",
      content: (
        <>
          {patients.length === 0 && <EmptyLine>No patients are registered yet.</EmptyLine>}
          <ul className={cn(patients.length > 0 && "border-t border-border")}>
            {patients.map((p) => (
              <Row key={p.id} href={`/patients/${p.id}`}>
                <Avatar name={p.fullName} size="sm" photo={p.photoKey ? `/patients/${p.id}/photo?v=${p.updatedAt.getTime()}` : null} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{p.fullName}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    <span className="font-mono">{p.patientCode}</span>, {registrationSourceLabels[p.registrationSource]}
                  </span>
                </span>
                <span className="whitespace-nowrap text-xs text-muted-foreground">{formatDate(p.registrationDate)}</span>
              </Row>
            ))}
          </ul>
          <ListLink href="/patients?sort=registered&dir=desc">All patients</ListLink>
        </>
      ),
    },
    activity && {
      key: "activity",
      label: "Activity",
      content: (
        <>
          {activity.length === 0 && <EmptyLine>Nothing has been recorded yet.</EmptyLine>}
          <ul className={cn(activity.length > 0 && "border-t border-border")}>
            {activity.map((e) => {
              const href = auditHref(e);
              return (
                <Row key={e.id} href={href && canOpenPage(user.permissions, href) ? href : null}>
                  <Avatar name={e.staffName ?? "System"} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 text-[13px]">{e.summary}</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      {e.staffName ?? "System"}, {formatRelative(e.at, timezone, now)}
                    </span>
                  </span>
                </Row>
              );
            })}
          </ul>
          <ListLink href="/settings/audit">Audit log</ListLink>
        </>
      ),
    },
  ].filter((t) => !!t);
  if (!tabs.length) return null;
  return (
    <Card>
      <Tabs defaultValue={tabs[0].key}>
        <CardHeader className="flex-wrap pb-4">
          <CardTitle className="py-2">Recent</CardTitle>
          <TabsList aria-label="Recent">
            {tabs.map((t) => (
              <TabsTrigger key={t.key} value={t.key}>
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </CardHeader>
        {tabs.map((t) => (
          <TabsContent key={t.key} value={t.key}>
            {t.content}
          </TabsContent>
        ))}
      </Tabs>
    </Card>
  );
}

/* ------------------------------------------------- follow-ups and balances */

const LISTED = 5;

export async function UpcomingFollowUpsCard({ today }: { today: DateString }) {
  const { rows, total } = await listFollowUps({ view: "upcoming", page: 1 }, today);
  return (
    <Card>
      <CardHeader className="pb-4">
        <div>
          <CardTitle>Upcoming follow-ups</CardTitle>
          <CardDescription>{total ? `${pluralize(total, "patient")} to contact after today` : "After today"}</CardDescription>
        </div>
        <BellRing className="size-4 text-muted-foreground" />
      </CardHeader>
      {rows.length === 0 && <EmptyLine>No follow-ups are planned.</EmptyLine>}
      <ul className={cn(rows.length > 0 && "border-t border-border")}>
        {rows.slice(0, LISTED).map((f) => (
          <Row key={f.id} href={`/patients/${f.patientId}?tab=follow-ups`}>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{f.patientName}</span>
              <span className="block truncate text-xs text-muted-foreground">{f.reason}</span>
            </span>
            <span className="whitespace-nowrap text-xs text-muted-foreground">{formatDate(f.dueDate, "day")}</span>
          </Row>
        ))}
      </ul>
      <ListLink href="/follow-ups?view=upcoming">All follow-ups</ListLink>
    </Card>
  );
}

export async function OutstandingBalancesCard({ currency, today }: { currency: string; today: DateString }) {
  const { rows, summary } = await listOutstanding({ page: 1 }, today);
  return (
    <Card>
      <CardHeader className="pb-4">
        <div>
          <CardTitle>Outstanding balances</CardTitle>
          <CardDescription>{summary.patients ? `Largest of ${pluralize(summary.patients, "patient")}` : "What patients owe"}</CardDescription>
        </div>
        <Wallet className="size-4 text-muted-foreground" />
      </CardHeader>
      {rows.length === 0 && <EmptyLine>No patient owes anything.</EmptyLine>}
      <ul className={cn(rows.length > 0 && "border-t border-border")}>
        {rows.slice(0, LISTED).map((r) => (
          <Row key={r.patientId} href={`/patients/${r.patientId}?tab=billing`}>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{r.patientName}</span>
              <span className="block truncate text-xs text-muted-foreground">
                <span className="font-mono">{r.patientCode}</span>, since {formatDate(r.oldest)}
              </span>
            </span>
            <span className="whitespace-nowrap text-sm font-semibold tabular-nums">{formatMoney(r.balance, currency)}</span>
          </Row>
        ))}
      </ul>
      <ListLink href="/billing?tab=outstanding">All balances</ListLink>
    </Card>
  );
}

/* --------------------------------------------- most performed treatments */

export async function TopTreatmentsCard({ today }: { today: DateString }) {
  const range = { from: addDays(today, -29), to: today };
  const rows = await treatmentsPerformed(range);
  const total = rows.reduce((n, r) => n + r.count, 0);
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Most performed treatments</CardTitle>
          <CardDescription>Last 30 days, {pluralize(total, "treatment")}</CardDescription>
        </div>
        <Stethoscope className="size-4 text-muted-foreground" />
      </CardHeader>
      <CardContent>
        {rows.length ? (
          <RankedBars items={rows.slice(0, 6).map((r) => ({ label: r.name, value: r.count, display: formatNumber(r.count) }))} />
        ) : (
          <p className="py-6 text-center text-[13px] text-muted-foreground">No treatments were recorded in the last 30 days.</p>
        )}
      </CardContent>
      <ListLink href={`/reports?tab=patients&from=${range.from}&to=${range.to}`}>Patient report</ListLink>
    </Card>
  );
}
