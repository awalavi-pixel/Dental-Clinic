import Link from "@/components/link";
import type { Metadata } from "next";
import { CalendarOff, CalendarPlus, ChevronLeft, ChevronRight, List } from "lucide-react";
import { can, getSettings, requireUser } from "@/server/auth";
import { listAppointmentsBetween, listBookableDentists, type AppointmentRow } from "@/server/services/appointments";
import { listDaysOff } from "@/server/services/days-off";
import { NoAccess } from "@/components/no-access";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SelectParam } from "@/components/url-filters";
import { actionable, rescheduleContext, type RescheduleContext } from "@/lib/appointments";
import { layoutLanes } from "@/lib/calendar";
import { appointmentStatusMeta } from "@/lib/labels";
import {
  addDays,
  addMonths,
  clockFromMinutes,
  eachDay,
  endOfMonth,
  formatClock,
  formatDate,
  formatRange,
  minutesOfDay,
  rangeToUtc,
  startOfMonth,
  startOfWeek,
  toZoned,
} from "@/lib/dates";
import { dayOffNotes, whyClosed, type DayOff } from "@/lib/days-off";
import { cn } from "@/lib/utils";
import { filteredHref, readDate, readEnum, readUuid } from "@/lib/search-params";
import { CalendarEvent } from "./calendar-event";

export const metadata: Metadata = { title: "Calendar" };

const VIEWS = ["day", "week", "month"] as const;
type View = (typeof VIEWS)[number];
const PX_PER_MIN = 1.1;

const STATUS_STYLE: Record<string, string> = {
  scheduled: "bg-slate-100 text-slate-800 dark:bg-slate-500/20 dark:text-slate-100",
  confirmed: "bg-violet-100 text-violet-900 dark:bg-violet-500/25 dark:text-violet-100",
  arrived: "bg-emerald-100 text-emerald-900 dark:bg-emerald-500/25 dark:text-emerald-100",
  in_treatment: "bg-blue-100 text-blue-900 dark:bg-blue-500/25 dark:text-blue-100",
  completed: "bg-cyan-50 text-cyan-900/80 dark:bg-cyan-500/15 dark:text-cyan-100/80",
};

export default async function CalendarPage({ searchParams }: PageProps<"/calendar">) {
  const user = await requireUser();
  if (!can(user, "appointments.view")) return <NoAccess what="the calendar" />;
  const [settings, sp, dentists] = await Promise.all([getSettings(), searchParams, listBookableDentists()]);
  const tz = settings.timezone;
  const now = new Date();
  const today = toZoned(now, tz).date;
  const view: View = readEnum(sp, "view", VIEWS) ?? "week";
  const anchor = readDate(sp, "date") ?? today;
  const dentistId = readUuid(sp, "dentist");

  const [from, to] =
    view === "day" ? [anchor, anchor] : view === "week" ? [startOfWeek(anchor), addDays(startOfWeek(anchor), 6)] : [startOfWeek(startOfMonth(anchor)), addDays(startOfWeek(startOfMonth(anchor)), 41)];
  const { start, end } = rangeToUtc(from, to, tz);
  const [rows, daysOff] = await Promise.all([listAppointmentsBetween(start, end, { dentistId }), listDaysOff({ from, to }, dentistId)]);

  const shift = (dir: -1 | 1) => (view === "day" ? addDays(anchor, dir) : view === "week" ? addDays(anchor, 7 * dir) : addMonths(anchor, dir));
  const href = (changes: Record<string, string | undefined>) => filteredHref("/calendar", { view, date: anchor, dentist: dentistId, ...changes });

  return (
    <div className="space-y-4">
      <PageHeader
        title="Calendar"
        className="mb-4"
        actions={
          <>
            <Button variant="outline" asChild>
              <Link href={`/appointments?from=${from}&to=${to}`}>
                <List /> List
              </Link>
            </Button>
            <Button variant="outline" asChild>
              <Link href="/calendar/days-off">
                <CalendarOff /> Days off
              </Link>
            </Button>
            {can(user, "appointments.manage") && (
              <Button variant="brand" asChild>
                <Link href="/appointments/new">
                  <CalendarPlus /> Book
                </Link>
              </Button>
            )}
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="inline-flex rounded-lg border border-border bg-card p-0.5 text-[13px] font-medium">
          {VIEWS.map((v) => (
            <Link
              key={v}
              href={href({ view: v })}
              className={cn("rounded-md px-3 py-1.5 capitalize transition", v === view ? "bg-brand text-brand-foreground" : "text-muted-foreground hover:text-foreground")}
            >
              {v}
            </Link>
          ))}
        </div>
        <div className="inline-flex items-center gap-1">
          <Button variant="outline" size="icon-sm" asChild>
            <Link href={href({ date: shift(-1) })} aria-label="Previous">
              <ChevronLeft />
            </Link>
          </Button>
          <Button variant="outline" size="sm" asChild>
            <Link href={href({ date: today })}>Today</Link>
          </Button>
          <Button variant="outline" size="icon-sm" asChild>
            <Link href={href({ date: shift(1) })} aria-label="Next">
              <ChevronRight />
            </Link>
          </Button>
        </div>
        <p className="text-sm font-medium">{view === "day" ? formatDate(anchor, "long") : view === "week" ? formatRange({ from, to }) : formatDate(anchor, "month")}</p>
        <div className="sm:ml-auto">
          <SelectParam name="dentist" placeholder="All dentists" options={dentists.map((d) => ({ value: d.id, label: d.fullName }))} />
        </div>
      </div>

      <Card className="overflow-hidden">
        {view === "month" ? (
          <MonthGrid from={from} anchor={anchor} today={today} rows={rows} dentistId={dentistId} workingDays={settings.workingDays} daysOff={daysOff} tz={tz} dayHref={(d) => href({ view: "day", date: d })} />
        ) : (
          <TimeGrid
            columns={
              view === "day"
                ? (dentistId ? dentists.filter((d) => d.id === dentistId) : dentists).map((d) => ({ key: d.id, date: anchor, dentistId: d.id, label: d.fullName, color: d.color }))
                : eachDay(from, to).map((d) => ({ key: d, date: d, dentistId: dentistId, label: formatDate(d, "day"), color: null }))
            }
            rows={rows}
            tz={tz}
            opening={settings.openingTime}
            closing={settings.closingTime}
            workingDays={settings.workingDays}
            daysOff={daysOff}
            now={now}
            reschedule={can(user, "appointments.manage") ? rescheduleContext(settings, dentists, now) : null}
            canRecord={(row) => can(user, "clinical.write") && (can(user, "records.all") || row.dentistId === user.id)}
            view={view}
            dayHref={(d) => href({ view: "day", date: d })}
          />
        )}
      </Card>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
        {Object.keys(STATUS_STYLE).map((s) => (
          <span key={s} className="inline-flex items-center gap-1.5">
            <span className={cn("size-3 rounded", STATUS_STYLE[s])} /> {appointmentStatusMeta[s].label}
          </span>
        ))}
        <span>Cancelled and no-show appointments are hidden.</span>
      </div>
    </div>
  );
}

type Column = { key: string; date: string; dentistId: string | undefined; label: string; color: string | null };

function TimeGrid({
  columns,
  rows,
  tz,
  opening,
  closing,
  workingDays,
  daysOff,
  now,
  reschedule,
  canRecord,
  view,
  dayHref,
}: {
  columns: Column[];
  rows: AppointmentRow[];
  tz: string;
  opening: string;
  closing: string;
  workingDays: number[];
  daysOff: DayOff[];
  now: Date;
  /** For people who manage appointments: they can book from an empty time and act on an appointment. */
  reschedule: RescheduleContext | null;
  canRecord: (row: AppointmentRow) => boolean;
  view: View;
  dayHref: (date: string) => string;
}) {
  const events = rows.map((r) => {
    const s = toZoned(r.startsAt, tz);
    const e = toZoned(r.endsAt, tz);
    const startMin = minutesOfDay(s.time);
    const endMin = e.date === s.date ? Math.max(minutesOfDay(e.time), startMin + 10) : 24 * 60;
    return { row: r, date: s.date, start: startMin, end: endMin, startTime: s.time, endTime: e.time };
  });
  const gridStart = Math.floor(Math.min(minutesOfDay(opening), ...events.map((e) => e.start)) / 60) * 60;
  const gridEnd = Math.ceil(Math.max(minutesOfDay(closing), ...events.map((e) => e.end)) / 60) * 60;
  const hours: number[] = [];
  for (let m = gridStart; m < gridEnd; m += 60) hours.push(m);
  const height = (gridEnd - gridStart) * PX_PER_MIN;
  const { date: today, time } = toZoned(now, tz);
  const nowMin = minutesOfDay(time);

  return (
    <div className="overflow-x-auto">
      <div className="min-w-[760px]">
        <div className="sticky top-0 z-10 grid border-b border-border bg-card" style={{ gridTemplateColumns: `64px repeat(${columns.length}, minmax(0, 1fr))` }}>
          <div />
          {columns.map((c) => (
            <div key={c.key} className={cn("border-l border-border px-3 py-2.5 text-[13px] font-medium", c.date === today && view === "week" && "text-brand")}>
              {view === "week" ? (
                <Link href={dayHref(c.date)} className="hover:text-brand">
                  {c.label}
                </Link>
              ) : (
                <span className="inline-flex items-center gap-2">
                  <span className="size-2 rounded-full" style={{ backgroundColor: c.color ?? undefined }} />
                  {c.label}
                </span>
              )}
              <DayNotes notes={dayOffNotes(c.date, c.dentistId ?? null, workingDays, daysOff)} />
            </div>
          ))}
        </div>
        <div className="grid" style={{ gridTemplateColumns: `64px repeat(${columns.length}, minmax(0, 1fr))` }}>
          <div className="relative" style={{ height }}>
            {hours.map((m) => (
              <div key={m} className="absolute right-2 -translate-y-1/2 text-[11px] tabular-nums text-muted-foreground" style={{ top: (m - gridStart) * PX_PER_MIN }}>
                {m === gridStart ? "" : formatClock(clockFromMinutes(m)).replace(":00", "")}
              </div>
            ))}
          </div>
          {columns.map((c) => {
            const closed = whyClosed(c.date, c.dentistId ?? null, workingDays, daysOff) !== null;
            const colEvents = layoutLanes(events.filter((e) => e.date === c.date && (view === "week" || e.row.dentistId === c.dentistId)));
            const open = minutesOfDay(opening);
            const close = minutesOfDay(closing);
            return (
              <div key={c.key} className={cn("relative border-l border-border", closed && "closed-day")} style={{ height }}>
                {hours.map((m) => (
                  <div key={m} className="absolute inset-x-0 border-t border-border/70" style={{ top: (m - gridStart) * PX_PER_MIN }} />
                ))}
                {/* outside opening hours */}
                <div className="absolute inset-x-0 top-0 bg-muted/50" style={{ height: Math.max(0, open - gridStart) * PX_PER_MIN }} />
                <div className="absolute inset-x-0 bottom-0 bg-muted/50" style={{ height: Math.max(0, gridEnd - close) * PX_PER_MIN }} />
                {reschedule &&
                  !closed &&
                  c.date >= today &&
                  Array.from({ length: (close - open) / 30 }, (_, i) => open + i * 30)
                    .filter((m) => c.date > today || m + 30 > nowMin)
                    .map((m) => (
                      <Link
                        key={m}
                        href={filteredHref("/appointments/new", { date: c.date, time: clockFromMinutes(m), dentist: c.dentistId ?? undefined })}
                        aria-label={`Book ${formatDate(c.date)} at ${formatClock(clockFromMinutes(m))}`}
                        className="group/slot absolute inset-x-0 flex items-center justify-center text-[11px] font-medium text-brand opacity-0 transition hover:bg-brand-soft hover:opacity-100"
                        style={{ top: (m - gridStart) * PX_PER_MIN, height: 30 * PX_PER_MIN }}
                      >
                        + {formatClock(clockFromMinutes(m))}
                      </Link>
                    ))}
                {colEvents.map((e) => (
                  <CalendarEvent
                    key={e.row.id}
                    row={e.row}
                    starts={formatClock(e.startTime)}
                    ends={formatClock(e.endTime)}
                    actions={reschedule && { appointment: actionable(e.row, now, tz), reschedule }}
                    canRecord={canRecord(e.row)}
                    className={cn(
                      "absolute flex cursor-pointer flex-col items-stretch overflow-hidden rounded-md border-l-[3px] px-1.5 py-0.5 text-left text-[11px] leading-[1.2] shadow-xs ring-1 ring-black/5 transition hover:z-20 hover:shadow-md data-[state=open]:z-20 data-[state=open]:ring-2 data-[state=open]:ring-brand",
                      STATUS_STYLE[e.row.status],
                    )}
                    style={{
                      top: (e.start - gridStart) * PX_PER_MIN + 1,
                      height: Math.max((e.end - e.start) * PX_PER_MIN - 2, 18),
                      left: `calc(${(e.lane / e.lanes) * 100}% + 2px)`,
                      width: `calc(${100 / e.lanes}% - 4px)`,
                      borderLeftColor: e.row.dentistColor ?? undefined,
                    }}
                  />
                ))}
                {c.date === today && nowMin >= gridStart && nowMin <= gridEnd && (
                  <div className="pointer-events-none absolute inset-x-0 z-10 border-t-2 border-danger" style={{ top: (nowMin - gridStart) * PX_PER_MIN }}>
                    <span className="absolute -left-1 -top-[5px] size-2 rounded-full bg-danger" />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** Why a day is closed, or who is away, in small print. */
function DayNotes({ notes }: { notes: string[] }) {
  return notes.map((note) => (
    <p key={note} title={note} className="truncate py-0.5 text-[11px] font-normal text-amber-700 dark:text-amber-300">
      {note}
    </p>
  ));
}

function MonthGrid({
  from,
  anchor,
  today,
  rows,
  dentistId,
  workingDays,
  daysOff,
  tz,
  dayHref,
}: {
  from: string;
  anchor: string;
  today: string;
  rows: AppointmentRow[];
  dentistId: string | undefined;
  workingDays: number[];
  daysOff: DayOff[];
  tz: string;
  dayHref: (date: string) => string;
}) {
  const days = eachDay(from, addDays(from, 41));
  const byDay = new Map<string, AppointmentRow[]>();
  for (const r of rows) {
    const d = toZoned(r.startsAt, tz).date;
    byDay.set(d, [...(byDay.get(d) ?? []), r]);
  }
  const monthStart = startOfMonth(anchor);
  const monthEnd = endOfMonth(anchor);
  return (
    <div>
      <div className="grid grid-cols-7 border-b border-border bg-subtle text-xs font-medium text-muted-foreground">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
          <div key={d} className="px-3 py-2">
            {d}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {days.map((d) => {
          const items = byDay.get(d) ?? [];
          const inMonth = d >= monthStart && d <= monthEnd;
          const closed = whyClosed(d, dentistId ?? null, workingDays, daysOff) !== null;
          return (
            <Link
              key={d}
              href={dayHref(d)}
              className={cn("min-h-28 border-b border-r border-border p-2 transition hover:bg-accent/50 [&:nth-child(7n)]:border-r-0", !inMonth && "bg-subtle/60 text-muted-foreground", closed && "closed-day")}
            >
              <div className="mb-1 flex items-center justify-between">
                <span className={cn("grid size-6 place-items-center rounded-full text-xs font-medium", d === today && "bg-brand text-brand-foreground")}>{Number(d.slice(8))}</span>
                {items.length > 0 && <span className="text-[11px] text-muted-foreground">{items.length}</span>}
              </div>
              <DayNotes notes={dayOffNotes(d, dentistId ?? null, workingDays, daysOff)} />
              <ul className="space-y-0.5">
                {items.slice(0, 3).map((r) => (
                  <li key={r.id} className={cn("truncate rounded px-1.5 py-0.5 text-[11px]", STATUS_STYLE[r.status])}>
                    {formatClock(toZoned(r.startsAt, tz).time).replace(":00", "")} {r.patientName}
                  </li>
                ))}
                {items.length > 3 && <li className="px-1.5 text-[11px] text-muted-foreground">+{items.length - 3} more</li>}
              </ul>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
