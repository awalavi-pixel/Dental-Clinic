import { cookies } from "next/headers";
import { Sidebar } from "@/components/layout/sidebar";
import { MobileNav } from "@/components/layout/mobile-nav";
import { CommandPalette } from "@/components/layout/command-palette";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { NotificationBell } from "@/components/layout/notification-bell";
import { UserMenu } from "@/components/layout/user-menu";
import { ROLE_LABELS } from "@/lib/permissions";
import { formatClock, formatRelative, today } from "@/lib/dates";
import { logoUrl } from "@/lib/settings";
import { getSettings, requireUser } from "@/server/auth";
import { collectAlerts } from "@/server/services/alerts";
import { listNotifications } from "@/server/services/notifications";
import { isClinicOpen, sidebarBadges } from "@/server/queries/shell";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const settings = await getSettings();
  const day = today(settings.timezone);
  await collectAlerts(settings, day);
  const [badges, notes, jar] = await Promise.all([sidebarBadges(day, settings.timezone), listNotifications(user.id, { limit: 15 }), cookies()]);
  const theme = jar.get("theme")?.value === "light" ? "light" : "dark";
  const sidebarProps = {
    clinicName: settings.name,
    logo: logoUrl(settings),
    permissions: user.permissions,
    badges,
    hours: `${formatClock(settings.openingTime)} – ${formatClock(settings.closingTime)}`,
    isOpenNow: isClinicOpen(settings),
  };
  const roleLabel = user.designation ?? ROLE_LABELS[user.role];

  return (
    <div className="min-h-dvh">
      <Sidebar {...sidebarProps} />
      <div className="flex min-h-dvh flex-col lg:pl-[264px]">
        <header className="no-print sticky top-0 z-20 border-b border-border bg-header backdrop-blur-xl">
          <div className="flex h-[76px] items-center gap-3 px-4 sm:px-6 lg:px-8">
            <MobileNav {...sidebarProps} />
            <div className="min-w-0 flex-1">
              <CommandPalette permissions={user.permissions} />
            </div>
            <div className="flex items-center gap-2 sm:gap-3">
              <ThemeToggle theme={theme} />
              <NotificationBell
                unread={notes.unread}
                items={notes.items.map((n) => ({
                  id: n.id,
                  title: n.title,
                  body: n.body,
                  link: n.link,
                  type: n.type,
                  read: n.readAt !== null,
                  when: formatRelative(n.createdAt, settings.timezone),
                }))}
              />
              <UserMenu name={user.fullName} roleLabel={roleLabel} email={user.email} />
            </div>
          </div>
        </header>
        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
        <footer className="no-print flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3 text-xs text-muted-foreground sm:px-6 lg:px-8">
          <span className="inline-flex items-center gap-2">
            <span className="size-2 rounded-full bg-success shadow-[0_0_0_3px_color-mix(in_srgb,var(--success)_20%,transparent)]" />
            System online
          </span>
          <span>
            © {day.slice(0, 4)} {settings.name}. All rights reserved.
          </span>
        </footer>
      </div>
    </div>
  );
}
