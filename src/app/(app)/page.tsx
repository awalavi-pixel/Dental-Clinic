import type { Metadata } from "next";
import { can, getSettings, requireUser } from "@/server/auth";
import { listAppointmentsBetween } from "@/server/services/appointments";
import { listDaysOff } from "@/server/services/days-off";
import { followUpSummary } from "@/server/services/followups";
import { getPatient, getPatientStats } from "@/server/services/patients";
import { nextPatient } from "@/lib/appointments";
import { rangeToUtc, toZoned } from "@/lib/dates";
import { describeDayOff } from "@/lib/days-off";
import { greetingName } from "@/lib/staff";
import { pluralize } from "@/lib/utils";
import {
  NextPatientCard,
  OutstandingBalancesCard,
  PendingTasksCard,
  QuickActions,
  RecentCard,
  TodaySchedule,
  TopTreatmentsCard,
  UpcomingFollowUpsCard,
  type NextPatient,
} from "./dashboard-cards";
import { Hero } from "./dashboard-hero";
import { RevenueSection } from "./dashboard-revenue";
import { KpiTiles } from "./dashboard-tiles";

export const metadata: Metadata = { title: "Dashboard" };

/** The clinic at a glance. Each part shows only to the people whose role covers it. */
export default async function DashboardPage({ searchParams }: PageProps<"/">) {
  const user = await requireUser();
  const [settings, sp] = await Promise.all([getSettings(), searchParams]);
  const tz = settings.timezone;
  const { currency } = settings;
  const now = new Date();
  const today = toZoned(now, tz).date;
  const { start, end } = rangeToUtc(today, today, tz);

  const [schedule, daysOff, followUps] = await Promise.all([
    can(user, "appointments.view") ? listAppointmentsBetween(start, end, { includeInactive: true }) : null,
    can(user, "appointments.view") ? listDaysOff({ from: today, to: today }) : [],
    can(user, "followups.manage") ? followUpSummary(today, tz) : null,
  ]);
  const upcoming = schedule && can(user, "patients.view") ? nextPatient(schedule, now) : null;
  const next: NextPatient | null = upcoming
    ? await Promise.all([getPatient(upcoming.patientId), getPatientStats(upcoming.patientId)]).then(([patient, stats]) => (patient ? { appointment: upcoming, patient, stats } : null))
    : null;

  const count = (...statuses: string[]) => (schedule ?? []).filter((a) => statuses.includes(a.status)).length;
  const due = followUps ? followUps.overdue + followUps.dueToday : 0;
  const summary = [
    ...daysOff.map(describeDayOff),
    schedule &&
      (schedule.length === 0
        ? "No appointments are booked for today."
        : `${pluralize(schedule.length, "appointment")} today: ${[
            count("completed") && `${count("completed")} completed`,
            count("arrived", "in_treatment") && `${count("arrived", "in_treatment")} in the clinic now`,
            count("scheduled", "confirmed") && `${count("scheduled", "confirmed")} still to come`,
            count("cancelled", "no_show") && `${count("cancelled", "no_show")} cancelled or missed`,
          ]
            .filter(Boolean)
            .join(", ")}.`),
    due > 0 && `${pluralize(due, "follow-up")} need${due === 1 ? "s" : ""} attention.`,
  ]
    .filter(Boolean)
    .join(" ");

  const lists = [
    can(user, "followups.manage") && <UpcomingFollowUpsCard key="followups" today={today} />,
    can(user, "billing.view") && <OutstandingBalancesCard key="balances" currency={currency} today={today} />,
    can(user, "reports.operational") && <TopTreatmentsCard key="treatments" today={today} />,
  ].filter(Boolean);

  return (
    <div className="space-y-6">
      <Hero greeting={greetingName(user.fullName)} today={today} summary={summary} settings={settings} />
      <KpiTiles user={user} settings={settings} today={today} now={now} schedule={schedule} />
      <QuickActions user={user} />
      {can(user, "reports.financial") && <RevenueSection sp={sp} settings={settings} today={today} />}
      <div className="grid items-start gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          {schedule && <TodaySchedule rows={schedule} timeZone={tz} canBook={can(user, "appointments.manage")} />}
          <RecentCard user={user} settings={settings} now={now} />
        </div>
        <div className="space-y-6">
          {schedule && can(user, "patients.view") && <NextPatientCard next={next} user={user} timeZone={tz} currency={currency} today={today} />}
          <PendingTasksCard user={user} settings={settings} today={today} />
        </div>
      </div>
      {lists.length > 0 && <div className="grid items-start gap-6 md:grid-cols-2 xl:grid-cols-3">{lists}</div>}
    </div>
  );
}
