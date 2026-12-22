import { daysBetween } from "@/lib/dates";

/** "3 days overdue", "Due today", "Tomorrow" or "In 5 days", coloured by urgency. */
export function DueText({ dueDate, today }: { dueDate: string; today: string }) {
  const days = daysBetween(today, dueDate);
  if (days < 0) return <span className="text-danger">{days === -1 ? "1 day overdue" : `${-days} days overdue`}</span>;
  if (days === 0) return <span className="text-warning">Due today</span>;
  return <span className="text-muted-foreground">{days === 1 ? "Tomorrow" : `In ${days} days`}</span>;
}
