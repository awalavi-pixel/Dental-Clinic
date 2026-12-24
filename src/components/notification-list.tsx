"use client";
import Link from "@/components/link";
import { useTransition } from "react";
import { CheckCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { serverAnswer } from "@/components/server-answer";
import type { NotificationItem, StaffAlert } from "@/lib/notifications";
import { cn } from "@/lib/utils";
import { markAllNotificationsRead, markNotificationRead } from "@/server/actions/notifications";

const DOT_COLORS: Record<StaffAlert, string> = {
  low_stock: "bg-amber-500",
  expiry: "bg-amber-500",
  follow_up: "bg-violet-500",
  appointment: "bg-blue-500",
  payment: "bg-emerald-500",
};

/** Notifications as links to the work they are about. Opening one marks it read. */
export function NotificationList({ items, onOpen, className }: { items: NotificationItem[]; onOpen?: () => void; className?: string }) {
  const [, startTransition] = useTransition();
  const open = (item: NotificationItem) => {
    if (!item.read) {
      startTransition(async () => {
        await serverAnswer(markNotificationRead(item.id));
      });
    }
    onOpen?.();
  };
  return (
    <ul className={cn("divide-y divide-border", className)}>
      {items.map((item) => (
        <li key={item.id}>
          <Link href={item.link} onClick={() => open(item)} className="flex gap-3 px-4 py-3 transition-colors hover:bg-accent/60 focus-visible:-outline-offset-2">
            <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", item.read ? "bg-transparent" : DOT_COLORS[item.type])} />
            <span className="min-w-0 flex-1">
              <span className={cn("block text-[13px] leading-snug", !item.read && "font-medium")}>
                {item.title}
                {!item.read && <span className="sr-only"> (unread)</span>}
              </span>
              <span className="mt-0.5 block text-xs text-muted-foreground">{item.body}</span>
              <span className="mt-1 block text-[11px] text-muted-foreground">{item.when}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function MarkAllReadButton(props: Pick<React.ComponentProps<typeof Button>, "variant" | "size" | "className">) {
  const [pending, startTransition] = useTransition();
  const markAll = () =>
    startTransition(async () => {
      await serverAnswer(markAllNotificationsRead());
    });
  return (
    <Button type="button" disabled={pending} onClick={markAll} {...props}>
      <CheckCheck /> Mark all read
    </Button>
  );
}
