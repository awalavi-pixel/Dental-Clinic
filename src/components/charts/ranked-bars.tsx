import { cn } from "@/lib/utils";

/** `exact` is the full figure for the tooltip when `display` is shortened. */
export type RankedItem = { label: string; value: number; display: string; exact?: string };

/**
 * Part-to-whole and rankings as horizontal bars in one hue, largest first, each with its value at the
 * tip. Every value is printed, so the bars double as their own table. `series` keeps the hue the same
 * figure has in other charts.
 */
export function RankedBars({ items, series = 1, className }: { items: RankedItem[]; series?: 1 | 2; className?: string }) {
  const max = Math.max(0, ...items.map((i) => i.value));
  return (
    <ul className={className}>
      {items.map((item) => (
        <li key={item.label} title={`${item.label}: ${item.exact ?? item.display}`} className="group py-1 text-[13px]">
          <span className="block truncate text-muted-foreground">{item.label}</span>
          <span className="mt-0.5 flex items-center gap-2">
            <span
              className={cn("h-2.5 rounded-r-[4px] transition-opacity group-hover:opacity-80", series === 1 ? "bg-series-1" : "bg-series-2")}
              style={{ width: max > 0 ? `calc((100% - 6.5rem) * ${item.value / max})` : 0 }}
            />
            <span className="shrink-0 font-medium tabular-nums">{item.display}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
