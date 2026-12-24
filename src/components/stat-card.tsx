import Link from "@/components/link";
import type { LucideIcon } from "lucide-react";
import { Card } from "./ui/card";
import { cn } from "@/lib/utils";

const COLORS = {
  blue: "text-brand",
  violet: "text-violet-600 dark:text-violet-400",
  green: "text-success",
  amber: "text-amber-600 dark:text-amber-400",
};

/**
 * A labelled figure for summary rows above lists, reports and the dashboard. `look` gives it an icon and
 * `trend` a sparkline, both in one colour and left out where there is little room; `href` makes the whole
 * tile open the records behind it.
 */
export function StatCard({
  label,
  value,
  hint,
  tone,
  title,
  look,
  trend,
  href,
}: {
  label: string;
  value: string;
  hint?: React.ReactNode;
  tone?: "green" | "red" | "amber";
  /** The exact figure, when `value` is shortened. */
  title?: string;
  look?: { icon: LucideIcon; color: keyof typeof COLORS };
  trend?: React.ReactNode;
  href?: string;
}) {
  const card = (
    <Card className={cn("flex h-full flex-col p-4", href && "transition-colors group-hover:border-brand/40")}>
      <div className="flex items-center gap-2.5">
        {look && (
          <span className={cn("hidden size-9 shrink-0 place-items-center rounded-lg bg-current/10 sm:grid", COLORS[look.color])}>
            <look.icon className="size-5" />
          </span>
        )}
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">{label}</p>
          <p
            title={title}
            className={cn(
              "mt-0.5 whitespace-nowrap text-lg font-semibold leading-7 sm:text-xl",
              tone === "green" && "text-success",
              tone === "red" && "text-danger",
              tone === "amber" && "text-amber-600 dark:text-amber-400",
            )}
          >
            {value}
          </p>
        </div>
      </div>
      {hint && <div className={cn("text-xs text-muted-foreground", look ? "mt-1 sm:mt-2.5" : "mt-0.5")}>{hint}</div>}
      {trend && <div className={cn("mt-auto hidden pt-3 sm:block short:hidden", look && COLORS[look.color])}>{trend}</div>}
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
