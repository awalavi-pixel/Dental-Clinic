export type RankedItem = { label: string; value: number; display: string };

/**
 * Part-to-whole and rankings as horizontal bars in one hue, largest first, each with its value at the
 * tip. Every value is printed, so the bars double as their own table.
 */
export function RankedBars({ items, className }: { items: RankedItem[]; className?: string }) {
  const max = Math.max(0, ...items.map((i) => i.value));
  return (
    <ul className={className}>
      {items.map((item) => (
        <li key={item.label} title={`${item.label}: ${item.display}`} className="group py-1.5 text-[13px]">
          <span className="block truncate text-muted-foreground">{item.label}</span>
          <span className="mt-1 flex items-center gap-2">
            <span
              className="h-2.5 rounded-r-[4px] bg-series-1 transition-opacity group-hover:opacity-80"
              style={{ width: max > 0 ? `calc((100% - 4rem) * ${item.value / max})` : 0 }}
            />
            <span className="shrink-0 font-medium tabular-nums">{item.display}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
