"use client";
import Link from "@/components/link";
import { usePathname } from "next/navigation";
import { CalendarPlus } from "lucide-react";
import { cn } from "@/lib/utils";
import { Logo } from "../brand";
import { NAV_ITEMS } from "./nav-items";
import type { Permission } from "@/lib/permissions";

export type SidebarProps = {
  clinicName: string;
  /** Address of the clinic's own logo, if it has one. */
  logo: string | null;
  permissions: Permission[];
  badges: { appointments: number; followUps: number };
  hours: string;
  isOpenNow: boolean;
  onNavigate?: () => void;
};

export function SidebarContent({ clinicName, logo, permissions, badges, hours, isOpenNow, onNavigate }: SidebarProps) {
  const pathname = usePathname();
  const items = NAV_ITEMS.filter((item) => !item.permission || item.permission.some((p) => permissions.includes(p)));
  const canBook = permissions.includes("appointments.manage");

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-[76px] shrink-0 items-center px-6">
        <Link href="/" onClick={onNavigate} aria-label={`${clinicName} dashboard`}>
          <Logo name={clinicName} src={logo} />
        </Link>
      </div>
      <nav className="min-h-0 flex-1 overflow-y-auto px-3 pb-4 pt-2" aria-label="Main">
        <ul className="space-y-0.5">
          {items.map((item) => {
            const active = item.href === "/" ? pathname === "/" : pathname === item.href || pathname.startsWith(`${item.href}/`);
            const badge = item.badgeKey ? badges[item.badgeKey] : 0;
            const Icon = item.icon;
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  onClick={onNavigate}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    // Lower rows in the window of a small laptop, so that the last pages of the menu need no scrolling.
                    "group relative flex h-10 items-center gap-3 rounded-xl px-3 text-[13.5px] font-medium text-sidebar-foreground transition-colors hover:bg-sidebar-active/70 hover:text-sidebar-active-foreground lg:[@media(max-height:771px)]:h-8",
                    active &&
                      "bg-sidebar-active text-sidebar-active-foreground shadow-[inset_0_0_0_1px_var(--sidebar-border)] before:absolute before:left-0 before:top-2 before:bottom-2 before:w-[3px] before:rounded-full before:bg-brand",
                  )}
                >
                  <Icon className={cn("size-[18px] shrink-0 opacity-80", active && "text-brand opacity-100")} strokeWidth={1.9} />
                  <span className="truncate">{item.label}</span>
                  {badge > 0 && (
                    <span className="ml-auto grid h-5 min-w-5 place-items-center rounded-full bg-brand px-1.5 text-[11px] font-semibold tabular-nums text-white">
                      {badge > 99 ? "99+" : badge}
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      {/* Only where the whole menu fits above it. */}
      <div className="hidden shrink-0 p-4 [@media(min-height:952px)]:block">
        <div className="relative overflow-hidden rounded-2xl border border-sidebar-border bg-gradient-to-br from-[#12325a] via-[#0f2747] to-[#0b1a30] p-4 text-white">
          <svg viewBox="0 0 120 120" className="pointer-events-none absolute -right-6 -top-6 size-28 text-white/[0.07]" aria-hidden>
            <path
              transform="scale(5)"
              d="M12 4.4C10.6 3.2 9.1 2.6 7.6 2.6 4.9 2.6 3.2 4.7 3.2 7.6c0 2 .6 3.4 1.1 5.1.6 2.1.9 4.6 1.6 6.7.4 1.3 1 2.1 1.7 2.1.9 0 1.3-.9 1.6-2.3.4-1.9.6-3.6 1.3-4.6.4-.6.9-.9 1.5-.9s1.1.3 1.5.9c.7 1 .9 2.7 1.3 4.6.3 1.4.7 2.3 1.6 2.3.7 0 1.3-.8 1.7-2.1.7-2.1 1-4.6 1.6-6.7.5-1.7 1.1-3.1 1.1-5.1 0-2.9-1.7-5-4.4-5-1.5 0-3 .6-4.4 1.8z"
              fill="currentColor"
            />
          </svg>
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-white/70">
            <span className={cn("size-1.5 rounded-full", isOpenNow ? "bg-emerald-400" : "bg-slate-400")} />
            {isOpenNow ? "Open now" : "Closed now"} · {hours}
          </div>
          <p className="mt-2 text-[15px] font-semibold leading-snug">Your Smile, Our Priority</p>
          <p className="mt-0.5 text-[11.5px] text-white/65">Advanced Care. Lasting Results.</p>
          {canBook && (
            <Link
              href="/appointments/new"
              onClick={onNavigate}
              className="mt-3 inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3 text-xs font-medium transition hover:bg-white/20"
            >
              <CalendarPlus className="size-3.5" /> Book Appointment
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}

export function Sidebar(props: SidebarProps) {
  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-[264px] border-r border-sidebar-border bg-sidebar lg:block">
      <SidebarContent {...props} />
    </aside>
  );
}
