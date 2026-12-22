import { Banknote, CalendarDays, ChartNoAxesColumnIncreasing, CircleCheck, Hourglass, Stethoscope, Users, Wallet } from "lucide-react";
import { can, type CurrentUser } from "@/server/auth";
import { listAppointmentsBetween, type AppointmentRow } from "@/server/services/appointments";
import { appointmentsByPeriod, countTreatments, treatmentsByPeriod, treatmentValue } from "@/server/services/clinic-analytics";
import { financeByPeriod, financialSummary, outstandingByPeriod, receivables } from "@/server/services/finance-analytics";
import { patientsByPeriod, patientSummary } from "@/server/services/patient-analytics";
import type { ClinicSettings } from "@/server/services/settings";
import { SparkLine } from "@/components/charts/spark-line";
import { Delta } from "@/components/measure-tiles";
import { StatCard } from "@/components/stat-card";
import { OPEN_STATUSES } from "@/lib/appointments";
import { addDays, formatClock, formatDate, formatRange, rangeToUtc, toZoned, type DateString } from "@/lib/dates";
import { formatCompact, formatMoney, formatNumber } from "@/lib/money";
import { lastTwelveMonths, monthToDate, previousRange } from "@/lib/reports";
import { cn, pluralize } from "@/lib/utils";

/** The headline figures, each with the comparison that says most about it. People see the ones their role covers. */

type TileProps = { settings: ClinicSettings; today: DateString };

/** Columns on wide screens by number of tiles, so that no row is left half empty; phones show two per row. */
const TILE_GRID: Record<number, string> = {
  3: "sm:grid-cols-3",
  5: "lg:grid-cols-3 xl:grid-cols-5",
  6: "lg:grid-cols-3",
};

export async function KpiTiles({ user, settings, today, now, schedule }: TileProps & { user: CurrentUser; now: Date; schedule: AppointmentRow[] | null }) {
  const tiles = (
    await Promise.all([
      can(user, "patients.view") ? patientsTile({ settings, today }) : [],
      schedule ? appointmentTiles({ settings, today, now, schedule }) : [],
      can(user, "reports.financial") ? revenueTiles({ settings, today }) : [],
      can(user, "billing.view") ? outstandingTile({ settings, today }) : [],
      can(user, "reports.operational") ? treatmentsTile({ today }) : [],
    ])
  ).flat();
  if (!tiles.length) return null;
  return <div className={cn("grid grid-cols-2 gap-3", TILE_GRID[tiles.length] ?? "xl:grid-cols-4")}>{tiles}</div>;
}

function Lines({ children }: { children: React.ReactNode[] }) {
  return children.filter(Boolean).map((line, i) => (
    <span key={i} className="block">
      {line}
    </span>
  ));
}

async function patientsTile({ today }: TileProps) {
  const month = monthToDate(today);
  const previous = previousRange(month);
  const [current, before, months] = await Promise.all([patientSummary(month), patientSummary(previous), patientsByPeriod(lastTwelveMonths(today), "month")]);
  return [
    <StatCard
      key="patients"
      label="Total patients"
      value={formatNumber(current.registered)}
      hint={
        <Lines>
          {`${current.added} new this month`}
          {`${before.added} by ${formatDate(previous.to, "short")}`}
        </Lines>
      }
      look={{ icon: Users, color: "blue" }}
      trend={<SparkLine label="New patients per month over the last 12 months" points={months.map((m) => ({ label: m.title, value: m.added, display: pluralize(m.added, "new patient") }))} />}
      href="/patients"
    />,
  ];
}

async function appointmentTiles({ settings, today, now, schedule }: TileProps & { now: Date; schedule: AppointmentRow[] }) {
  const lastWeek = addDays(today, -7);
  const { start, end } = rangeToUtc(lastWeek, lastWeek, settings.timezone);
  const [before, days] = await Promise.all([
    listAppointmentsBetween(start, end, { includeInactive: true }),
    appointmentsByPeriod({ from: addDays(today, -13), to: addDays(today, 13) }, "day", settings.timezone),
  ]);
  const [lastDays, nextDays] = [days.slice(0, 14), days.slice(13)];
  const thisTimeLastWeek = new Date(now.getTime() - 7 * 86_400_000);
  const weekday = `Last ${formatDate(lastWeek, "weekdayLong")}`;

  const completed = schedule.filter((a) => a.status === "completed").length;
  const open = schedule.filter((a) => OPEN_STATUSES.includes(a.status));
  const inClinic = open.filter((a) => a.status === "arrived" || a.status === "in_treatment").length;
  const nextUp = open.find((a) => (a.status === "scheduled" || a.status === "confirmed") && a.endsAt > now);
  const cancelled = schedule.filter((a) => a.status === "cancelled").length;
  const missed = schedule.filter((a) => a.status === "no_show").length;
  const lost = [cancelled && `${cancelled} cancelled`, missed && pluralize(missed, "no-show")].filter(Boolean).join(", ");
  return [
    <StatCard
      key="today"
      label="Appointments today"
      value={formatNumber(schedule.length)}
      hint={
        <Lines>
          {schedule.length ? lost || "None cancelled" : "Nothing booked"}
          {`${weekday}: ${before.length}`}
        </Lines>
      }
      look={{ icon: CalendarDays, color: "violet" }}
      trend={<SparkLine label="Appointments per day over the last 14 days" points={lastDays.map((d) => ({ label: d.title, value: d.booked, display: pluralize(d.booked, "appointment") }))} />}
      href="/appointments"
    />,
    <StatCard
      key="completed"
      label="Completed today"
      value={formatNumber(completed)}
      hint={
        <Lines>
          {`Of ${schedule.length} booked`}
          {`${weekday} by this time: ${before.filter((a) => a.status === "completed" && a.endsAt <= thisTimeLastWeek).length}`}
        </Lines>
      }
      look={{ icon: CircleCheck, color: "green" }}
      trend={<SparkLine label="Completed appointments per day over the last 14 days" points={lastDays.map((d) => ({ label: d.title, value: d.completed, display: `${d.completed} completed` }))} />}
      href="/appointments?status=completed"
    />,
    <StatCard
      key="pending"
      label="Pending today"
      value={formatNumber(open.length)}
      hint={
        <Lines>
          {inClinic ? `${inClinic} in the clinic now` : "No one waiting now"}
          {nextUp ? `Next at ${formatClock(toZoned(nextUp.startsAt, settings.timezone).time)}` : open.length ? "" : "Nothing left to do"}
        </Lines>
      }
      look={{ icon: Hourglass, color: "violet" }}
      trend={<SparkLine label="Appointments still to come, per day for the next 14 days" now={0} points={nextDays.map((d) => ({ label: d.title, value: d.expected + d.inClinic, display: `${d.expected + d.inClinic} to come` }))} />}
      href="/appointments?status=open"
    />,
  ];
}

async function revenueTiles({ settings, today }: TileProps) {
  const tz = settings.timezone;
  const { currency } = settings;
  const month = monthToDate(today);
  const previous = previousRange(month);
  const lastWeek = addDays(today, -7);
  const [day, sameDayLastWeek, current, before, days, months] = await Promise.all([
    financialSummary({ from: today, to: today }, tz),
    financialSummary({ from: lastWeek, to: lastWeek }, tz),
    financialSummary(month, tz),
    financialSummary(previous, tz),
    financeByPeriod({ from: addDays(today, -13), to: today }, "day", tz),
    financeByPeriod(lastTwelveMonths(today), "month", tz),
  ]);
  const billed = (points: typeof days) => points.map((p) => ({ label: p.title, value: Number(p.billed), display: `${formatMoney(p.billed, currency)} billed` }));
  return [
    <StatCard
      key="revenue-today"
      label="Today's revenue"
      value={`${currency} ${formatCompact(day.billed)}`}
      title={`${formatMoney(day.billed, currency)} billed today`}
      hint={
        <Lines>
          {`${formatMoney(day.collected, currency)} collected`}
          {`Last ${formatDate(lastWeek, "weekdayLong")}: ${formatMoney(sameDayLastWeek.billed, currency)}`}
        </Lines>
      }
      look={{ icon: Banknote, color: "blue" }}
      trend={<SparkLine label="Billed per day over the last 14 days" points={billed(days)} />}
      href={`/billing?from=${today}&to=${today}`}
    />,
    <StatCard
      key="revenue-month"
      label="Monthly revenue"
      value={`${currency} ${formatCompact(current.billed)}`}
      title={`${formatMoney(current.billed, currency)} billed this month`}
      hint={
        <Lines>
          {`${formatMoney(current.collected, currency)} collected`}
          <>
            <Delta measure={{ label: "", kind: "money", value: current.billed, previous: before.billed, better: "up" }} currency={currency} /> vs {formatRange(previous)}
          </>
        </Lines>
      }
      look={{ icon: ChartNoAxesColumnIncreasing, color: "blue" }}
      trend={<SparkLine label="Billed per month over the last 12 months" points={billed(months)} />}
      href={`/reports?tab=financial&from=${month.from}&to=${month.to}`}
    />,
  ];
}

async function outstandingTile({ settings, today }: TileProps) {
  const { currency } = settings;
  const [owed, months] = await Promise.all([receivables(today), outstandingByPeriod(lastTwelveMonths(today), "month", settings.timezone)]);
  const lastMonth = months[months.length - 2];
  return [
    <StatCard
      key="outstanding"
      label="Outstanding"
      value={`${currency} ${formatCompact(owed.amount)}`}
      title={formatMoney(owed.amount, currency)}
      hint={
        <Lines>
          {owed.invoices ? `On ${pluralize(owed.invoices, "unpaid invoice")}` : "Every invoice is paid"}
          <>
            <Delta measure={{ label: "", kind: "money", value: owed.amount, previous: lastMonth.outstanding, better: "down" }} currency={currency} /> since {formatDate(lastMonth.to, "short")}
          </>
        </Lines>
      }
      look={{ icon: Wallet, color: "amber" }}
      trend={<SparkLine label="Outstanding at the end of each month over the last 12 months" points={months.map((m) => ({ label: m.title, value: Number(m.outstanding), display: `${formatMoney(m.outstanding, currency)} outstanding` }))} />}
      href="/billing?tab=outstanding"
    />,
  ];
}

async function treatmentsTile({ today }: { today: DateString }) {
  const month = monthToDate(today);
  const previous = previousRange(month);
  const [total, current, before, months] = await Promise.all([countTreatments(), treatmentValue(month), treatmentValue(previous), treatmentsByPeriod(lastTwelveMonths(today), "month")]);
  return [
    <StatCard
      key="treatments"
      label="Total treatments"
      value={formatNumber(total)}
      hint={
        <Lines>
          {`${current.treatments} this month`}
          {`${before.treatments} by ${formatDate(previous.to, "short")}`}
        </Lines>
      }
      look={{ icon: Stethoscope, color: "green" }}
      trend={<SparkLine label="Treatments per month over the last 12 months" points={months.map((m) => ({ label: m.title, value: m.count, display: pluralize(m.count, "treatment") }))} />}
      href="/reports?tab=patients"
    />,
  ];
}
