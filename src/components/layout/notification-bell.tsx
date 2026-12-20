"use client";
import Link from "next/link";
import { useTransition } from "react";
import { Bell, BellOff, CheckCheck } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import { markAllNotificationsRead, markNotificationRead } from "@/server/actions/notifications";
import { cn } from "@/lib/utils";

export type NotificationItem = { id: string; title: string; body: string | null; link: string | null; when: string; read: boolean; type: string };

const dotColor: Record<string, string> = {
  low_stock: "bg-amber-500",
  expiry: "bg-amber-500",
  follow_up: "bg-violet-500",
  appointment: "bg-blue-500",
  payment: "bg-emerald-500",
  system: "bg-slate-400",
};

export function NotificationBell({ items, unread }: { items: NotificationItem[]; unread: number }) {
  const [pending, startTransition] = useTransition();
  return (
    <Popover>
      <PopoverTrigger
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        className="relative grid size-10 cursor-pointer place-items-center rounded-full border border-border bg-card text-muted-foreground shadow-xs outline-none transition hover:bg-accent hover:text-foreground"
      >
        <Bell className="size-[18px]" />
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-danger px-1 text-[10.5px] font-semibold text-white ring-2 ring-background">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent className="w-[360px] p-0">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <p className="text-sm font-semibold">Notifications</p>
          {unread > 0 && (
            <button
              type="button"
              disabled={pending}
              onClick={() => startTransition(() => markAllNotificationsRead())}
              className="inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline disabled:opacity-50"
            >
              <CheckCheck className="size-3.5" /> Mark all read
            </button>
          )}
        </div>
        {items.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-4 py-10 text-center text-[13px] text-muted-foreground">
            <BellOff className="size-5" />
            You&apos;re all caught up.
          </div>
        ) : (
          <ul className="max-h-[420px] divide-y divide-border overflow-y-auto">
            {items.map((n) => {
              const content = (
                <div className="flex gap-3 px-4 py-3">
                  <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.read ? "bg-transparent" : (dotColor[n.type] ?? "bg-brand"))} />
                  <div className="min-w-0 flex-1">
                    <p className={cn("text-[13px] leading-snug", !n.read && "font-medium")}>{n.title}</p>
                    {n.body && <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{n.body}</p>}
                    <p className="mt-1 text-[11px] text-muted-foreground">{n.when}</p>
                  </div>
                </div>
              );
              return (
                <li key={n.id} className="transition-colors hover:bg-accent/60">
                  {n.link ? (
                    <Link href={n.link} onClick={() => !n.read && startTransition(() => markNotificationRead(n.id))}>
                      {content}
                    </Link>
                  ) : (
                    <button type="button" className="w-full text-left" onClick={() => !n.read && startTransition(() => markNotificationRead(n.id))}>
                      {content}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
