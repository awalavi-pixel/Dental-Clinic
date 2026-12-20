"use client";
import { clockFromMinutes, formatClock, minutesOfDay } from "@/lib/dates";
import { cn } from "@/lib/utils";
import type { BusySlot } from "@/server/services/appointments";

/**
 * Time slots between opening and closing for one dentist and day. Slots that would overlap an existing
 * appointment (for the chosen duration) are disabled; the database rejects double booking regardless.
 */
export function SlotPicker({
  opening,
  closing,
  step,
  duration,
  busy,
  value,
  onChange,
  earliest,
  loading,
}: {
  opening: string;
  closing: string;
  step: number;
  duration: number;
  busy: BusySlot[];
  value: string;
  onChange: (time: string) => void;
  /** Minutes of day before which slots are in the past (today only). */
  earliest?: number;
  loading?: boolean;
}) {
  const open = minutesOfDay(opening);
  const close = minutesOfDay(closing);
  const busyRanges = busy.map((b) => ({ start: minutesOfDay(b.start), end: minutesOfDay(b.end), name: b.patientName }));
  const slots: number[] = [];
  for (let m = open; m < close; m += step) slots.push(m);

  return (
    <div className={cn("grid grid-cols-3 gap-1.5 sm:grid-cols-4 xl:grid-cols-5", loading && "pointer-events-none opacity-50")}>
      {slots.map((m) => {
        const clash = busyRanges.find((b) => m < b.end && m + duration > b.start);
        const past = earliest !== undefined && m < earliest;
        const late = m + duration > close;
        const time = clockFromMinutes(m);
        const selected = value === time;
        return (
          <button
            key={m}
            type="button"
            disabled={!!clash || past}
            title={clash ? `Booked: ${clash.name}` : late ? "Ends after closing time" : undefined}
            aria-pressed={selected}
            onClick={() => onChange(time)}
            className={cn(
              "h-9 rounded-lg border text-[13px] font-medium tabular-nums transition",
              "border-border bg-card hover:border-brand hover:text-brand",
              late && "border-dashed text-warning",
              selected && "border-brand bg-brand text-brand-foreground hover:text-brand-foreground",
              (clash || past) && "cursor-not-allowed border-transparent bg-muted text-muted-foreground/60 line-through hover:border-transparent hover:text-muted-foreground/60",
            )}
          >
            {formatClock(time)}
          </button>
        );
      })}
    </div>
  );
}
