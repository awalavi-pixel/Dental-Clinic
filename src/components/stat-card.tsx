import { Card } from "./ui/card";
import { cn } from "@/lib/utils";

/** A labelled figure for summary rows above lists and reports. */
export function StatCard({ label, value, hint, tone }: { label: string; value: string; hint?: React.ReactNode; tone?: "green" | "red" | "amber" }) {
  return (
    <Card className="px-5 py-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("mt-1 text-xl font-semibold tabular-nums", tone === "green" && "text-success", tone === "red" && "text-danger", tone === "amber" && "text-amber-600 dark:text-amber-400")}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
    </Card>
  );
}
