import { ArrowDown, ArrowUp } from "lucide-react";
import { StatCard } from "@/components/stat-card";
import { formatPercent } from "@/lib/money";
import { formatCell, measureChange, type Measure } from "@/lib/reports";
import { cn } from "@/lib/utils";

/** The change since the previous period: an arrow for its direction, green or red when that is good or bad news. */
export function Delta({ measure, currency }: { measure: Measure; currency: string }) {
  const change = measureChange(measure);
  if (change === null) return null;
  const before = `Previous period: ${formatCell(measure.previous!, measure.kind, currency)}`;
  if (Math.abs(change) < 0.005) return <span title={before}>No change</span>;
  const up = change > 0;
  const Icon = up ? ArrowUp : ArrowDown;
  const good = measure.better === undefined ? null : (measure.better === "up") === up;
  return (
    <span
      title={before}
      className={cn(
        "inline-flex items-center gap-0.5 font-medium",
        good === true && "text-emerald-700 dark:text-emerald-400",
        good === false && "text-red-700 dark:text-red-400",
      )}
    >
      <Icon className="size-3" aria-hidden />
      <span className="sr-only">{up ? "Up" : "Down"}</span>
      {formatPercent(Math.abs(change))}
    </span>
  );
}

/** Headline figures of a report, each with its change since the previous period and where it can be opened. */
export function MeasureTiles({ measures, currency, className }: { measures: Measure[]; currency: string; className?: string }) {
  return (
    <div className={cn("grid grid-cols-2 gap-3 sm:gap-4", className)}>
      {measures.map((m) => (
        <StatCard
          key={m.label}
          label={m.label}
          value={formatCell(m.value, m.kind, currency)}
          hint={
            <span className="flex flex-wrap items-center gap-x-1.5">
              <Delta measure={m} currency={currency} />
              {m.detail && <span>{m.detail}</span>}
            </span>
          }
          href={m.href}
        />
      ))}
    </div>
  );
}
