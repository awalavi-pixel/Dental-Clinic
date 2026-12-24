"use client";
import Link from "@/components/link";
import { useState } from "react";
import { Bell, BellOff } from "lucide-react";
import { MarkAllReadButton, NotificationList } from "../notification-list";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import type { NotificationItem } from "@/lib/notifications";

export function NotificationBell({ items, unread }: { items: NotificationItem[]; unread: number }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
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
      <PopoverContent className="w-[min(360px,calc(100vw-2rem))] p-0">
        <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
          <p className="text-sm font-semibold">Notifications</p>
          {unread > 0 && <MarkAllReadButton variant="link" size="xs" className="px-0" />}
        </div>
        {items.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-4 py-10 text-center text-[13px] text-muted-foreground">
            <BellOff className="size-5" />
            You&apos;re all caught up.
          </div>
        ) : (
          <NotificationList items={items} onOpen={close} className="max-h-[420px] overflow-y-auto" />
        )}
        <Link href="/notifications" onClick={close} className="block border-t border-border px-4 py-2.5 text-center text-[13px] font-medium text-brand hover:underline">
          All notifications
        </Link>
      </PopoverContent>
    </Popover>
  );
}
