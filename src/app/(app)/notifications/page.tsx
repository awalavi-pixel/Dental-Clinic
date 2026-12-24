import type { Metadata } from "next";
import Link from "@/components/link";
import { BellOff, SlidersHorizontal } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { LinkTabs } from "@/components/link-tabs";
import { MarkAllReadButton, NotificationList } from "@/components/notification-list";
import { PageHeader } from "@/components/page-header";
import { Pagination } from "@/components/pagination";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { notificationItem } from "@/lib/notifications";
import { flatParams, readEnum, readPage } from "@/lib/search-params";
import { can, getSettings, requireUser } from "@/server/auth";
import { listNotifications } from "@/server/services/notifications";

export const metadata: Metadata = { title: "Notifications" };

const PAGE_SIZE = 25;
const VIEWS = ["all", "unread"] as const;

export default async function NotificationsPage({ searchParams }: PageProps<"/notifications">) {
  const [user, settings, sp] = await Promise.all([requireUser(), getSettings(), searchParams]);
  const view = readEnum(sp, "view", VIEWS) ?? "all";
  const page = readPage(sp);
  const { items, total, unread } = await listNotifications(user.id, { unreadOnly: view === "unread", limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE });

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Notifications"
        description="Work that is waiting, for the areas your role covers."
        actions={
          <>
            {can(user, "settings.manage") && (
              <Button asChild variant="ghost" size="sm">
                <Link href="/settings/alerts">
                  <SlidersHorizontal /> Choose alerts
                </Link>
              </Button>
            )}
            {unread > 0 && <MarkAllReadButton variant="outline" size="sm" />}
          </>
        }
      />
      <LinkTabs
        active={view}
        tabs={[
          { key: "all", label: "All", href: "/notifications" },
          { key: "unread", label: "Unread", href: "/notifications?view=unread", count: unread },
        ]}
        className="mb-4"
      />
      <Card>
        {total === 0 ? (
          <EmptyState
            icon={BellOff}
            title={view === "unread" ? "You're all caught up" : "No notifications yet"}
            description={view === "unread" ? "Notifications you have read are under All." : "Follow-ups, bookings to confirm, overdue invoices and stock alerts appear here."}
          />
        ) : (
          <>
            <NotificationList items={items.map((n) => notificationItem(n, settings.timezone))} />
            <Pagination page={page} pageSize={PAGE_SIZE} total={total} params={flatParams(sp)} basePath="/notifications" />
          </>
        )}
      </Card>
    </div>
  );
}
