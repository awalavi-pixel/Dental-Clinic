import type { Metadata } from "next";
import { can, getSettings, requireUser } from "@/server/auth";
import { listAppointmentsBetween } from "@/server/services/appointments";
import { financialSummary, monthlyFinance, monthlyNewPatients, treatmentsByCategory } from "@/server/services/analytics";
import { listRecentActivity } from "@/server/services/audit";
import { followUpSummary } from "@/server/services/followups";
import { getPatient, getPatientStats } from "@/server/services/patients";
import { StatCard } from "@/components/stat-card";
import { SparkBars } from "@/components/charts/spark-bars";
import { TrendCard } from "@/components/charts/trend-card";
import { nextPatient } from "@/lib/appointments";
import { addDays, formatDate, rangeToUtc, startOfMonth, toZoned } from "@/lib/dates";
import { treatmentCategoryLabels } from "@/lib/labels";
import { formatCompact, formatMoney, formatNumber } from "@/lib/money";
import { greetingName } from "@/lib/staff";
import { cn, pluralize } from "@/lib/utils";
import { Hero, NextPatientCard, QuickActionsCard, RecentActivityCard, TodaySchedule, TreatmentsByCategoryCard, type NextPatient } from "./dashboard-cards";

export const metadata: Metadata = { title: "Dashboard" };

const TILE_GRID: Record<number, string> = {
  1: "sm:grid-cols-2 xl:grid-cols-4",
  2: "sm:grid-cols-2",
  3: "sm:grid-cols-3",
  4: "sm:grid-cols-2 xl:grid-cols-4",
  5: "sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5",
};

export default async function DashboardPage() {
  const user = await requireUser();
  const settings = await getSettings();
  const tz = settings.timezone;
  const currency = settings.currency;
  const now = new Date();
  const day = toZoned(now, tz).date;
  const { start, end } = rangeToUtc(day, day, tz);

  const [schedule, finance, months, newPatients, categories, followUps, activity] = await Promise.all([
    can(user, "appointments.view") ? listAppointmentsBetween(start, end) : null,
    can(user, "reports.financial") ? financialSummary(day, day, tz) : null,
    can(user, "reports.financial") ? monthlyFinance(day, 12, tz) : null,
    can(user, "reports.operational") ? monthlyNewPatients(day, 12) : null,
    can(user, "reports.operational") ? treatmentsByCategory(addDays(day, -29), day) : null,
    can(user, "followups.manage") ? followUpSummary(day, tz) : null,
    can(user, "audit.view") ? listRecentActivity(8) : null,
  ]);

  const upcoming = schedule && can(user, "patients.view") ? nextPatient(schedule, now) : null;
  const next: NextPatient | null = upcoming
    ? await Promise.all([getPatient(upcoming.patientId), getPatientStats(upcoming.patientId)]).then(([patient, stats]) => (patient ? { appointment: upcoming, patient, stats } : null))
    : null;

  const counts = schedule && {
    completed: schedule.filter((a) => a.status === "completed").length,
    inClinic: schedule.filter((a) => a.status === "arrived" || a.status === "in_treatment").length,
    toCome: schedule.filter((a) => a.status === "scheduled" || a.status === "confirmed").length,
  };
  const due = followUps ? followUps.overdue + followUps.dueToday : 0;
  const summary = [
    schedule &&
      counts &&
      (schedule.length === 0
        ? "No appointments are booked for today."
        : `${pluralize(schedule.length, "appointment")} today: ${[
            counts.completed && `${counts.completed} completed`,
            counts.inClinic && `${counts.inClinic} in the clinic now`,
            counts.toCome && `${counts.toCome} still to come`,
          ]
            .filter(Boolean)
            .join(", ")}.`),
    due > 0 && `${pluralize(due, "follow-up")} need${due === 1 ? "s" : ""} attention.`,
  ]
    .filter(Boolean)
    .join(" ");

  const monthLabel = (month: string) => formatDate(`${month}-01`, "monthYear");
  const tiles: React.ReactNode[] = [];
  if (schedule && counts) {
    tiles.push(
      <StatCard
        key="today"
        label="Today's appointments"
        value={formatNumber(schedule.length)}
        hint={schedule.length ? `${counts.completed} completed · ${counts.toCome + counts.inClinic} to go` : "Nothing booked"}
        href="/appointments"
      />,
    );
  }
  if (finance && months) {
    const current = months[months.length - 1];
    tiles.push(
      <StatCard
        key="collected"
        label="Collected this month"
        value={`${currency} ${formatCompact(current.collected)}`}
        title={formatMoney(current.collected, currency)}
        hint={finance.paymentCount ? `${formatMoney(finance.collected, currency)} today` : "Nothing yet today"}
        trend={
          <SparkBars
            label="Collected per month over the last 12 months"
            points={months.map((m) => ({ label: monthLabel(m.month), value: Number(m.collected), display: formatMoney(m.collected, currency) }))}
          />
        }
        href="/billing?tab=payments"
      />,
      <StatCard
        key="outstanding"
        label="Outstanding"
        value={`${currency} ${formatCompact(finance.outstanding)}`}
        title={formatMoney(finance.outstanding, currency)}
        hint={finance.openInvoiceCount ? `On ${pluralize(finance.openInvoiceCount, "unpaid invoice")}` : "Every invoice is paid"}
        href="/billing?tab=outstanding"
      />,
    );
  }
  if (newPatients) {
    const current = newPatients[newPatients.length - 1];
    tiles.push(
      <StatCard
        key="patients"
        label="New patients"
        value={formatNumber(current.count)}
        hint="Registered this month"
        trend={
          <SparkBars
            label="New patients per month over the last 12 months"
            points={newPatients.map((m) => ({ label: monthLabel(m.month), value: m.count, display: pluralize(m.count, "patient") }))}
          />
        }
        href={`/patients?regFrom=${startOfMonth(day)}&regTo=${day}&sort=registered&dir=desc`}
      />,
    );
  }
  if (followUps) {
    tiles.push(
      <StatCard
        key="followups"
        label="Follow-ups due"
        value={formatNumber(due)}
        hint={followUps.overdue ? `${followUps.overdue} overdue` : due ? "All due today" : "Nothing due"}
        tone={followUps.overdue ? "amber" : undefined}
        href="/follow-ups"
      />,
    );
  }

  const categoryTotal = categories?.reduce((n, c) => n + c.count, 0) ?? 0;
  const categoryItems = categories
    ? (categories.length > 7
        ? [...categories.slice(0, 6), { category: null, count: categories.slice(6).reduce((n, c) => n + c.count, 0) }]
        : categories
      ).map((c) => ({
        label: c.category ? treatmentCategoryLabels[c.category] : `${categories.length - 6} more categories`,
        value: c.count,
        display: formatNumber(c.count),
      }))
    : null;

  const main = [
    months && (
      <TrendCard
        key="revenue"
        title="Revenue overview"
        description={`Billed and collected per month, ${currency}`}
        periodHeading="Month"
        emptyText="Nothing has been billed or collected in the last 12 months."
        series={[
          { name: "Billed", color: "var(--series-1)" },
          { name: "Collected", color: "var(--series-2)" },
        ]}
        rows={months.map((m, i) => ({
          label: formatDate(`${m.month}-01`, "monthShort"),
          title: `${formatDate(`${m.month}-01`, "month")}${i === months.length - 1 ? " (so far)" : ""}`,
          values: [Number(m.billed), Number(m.collected)],
          display: [formatMoney(m.billed, currency), formatMoney(m.collected, currency)],
        }))}
      />
    ),
    schedule && <TodaySchedule key="schedule" rows={schedule} timeZone={tz} canBook={can(user, "appointments.manage")} />,
    activity && <RecentActivityCard key="activity" entries={activity} timeZone={tz} now={now} />,
  ].filter(Boolean);
  const side = [
    schedule && can(user, "patients.view") && <NextPatientCard key="next" next={next} user={user} timeZone={tz} currency={currency} today={day} />,
    <QuickActionsCard key="actions" user={user} />,
    categoryItems && <TreatmentsByCategoryCard key="categories" items={categoryItems} total={categoryTotal} />,
  ].filter(Boolean);

  return (
    <div className="space-y-6">
      <Hero greeting={greetingName(user.fullName)} date={day} summary={summary || null} tagline={settings.tagline} />
      {tiles.length > 0 && <div className={cn("grid gap-4", TILE_GRID[tiles.length])}>{tiles}</div>}
      {main.length > 0 ? (
        <div className="grid items-start gap-6 xl:grid-cols-3">
          <div className="space-y-6 xl:col-span-2">{main}</div>
          <div className="space-y-6">{side}</div>
        </div>
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-2 xl:grid-cols-3">{side}</div>
      )}
    </div>
  );
}
