import Link from "next/link";
import { Card } from "./ui/card";
import { cn } from "@/lib/utils";

/**
 * A labelled figure for summary rows above lists, reports and the dashboard. `trend` is an optional
 * sparkline beside the value; `href` makes the whole tile open the records behind the figure.
 */
export function StatCard({
  label,
  value,
  hint,
  tone,
  title,
  trend,
  href,
}: {
  label: string;
  value: string;
  hint?: React.ReactNode;
  tone?: "green" | "red" | "amber";
  /** The exact figure, when `value` is shortened. */
  title?: string;
  trend?: React.ReactNode;
  href?: string;
}) {
  const card = (
    <Card className={cn("h-full px-5 py-4", href && "transition-colors group-hover:border-brand/40")}>
      <p className="text-xs text-muted-foreground">{label}</p>
      <div className="mt-1 flex flex-wrap items-end justify-between gap-x-3 gap-y-2">
        <div>
          <p
            title={title}
            className={cn("whitespace-nowrap text-xl font-semibold", tone === "green" && "text-success", tone === "red" && "text-danger", tone === "amber" && "text-amber-600 dark:text-amber-400")}
          >
            {value}
          </p>
          {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
        </div>
        {trend}
      </div>
    </Card>
  );
  return href ? (
    <Link href={href} className="group block rounded-xl">
      {card}
    </Link>
  ) : (
    card
  );
}
