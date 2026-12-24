import type { Metadata } from "next";
import Link from "@/components/link";
import { Bell, Building2, Clock, DatabaseBackup, Download, FileText, FileUp, MessageCircle, ReceiptText, ScrollText, ShieldCheck, Stethoscope, TriangleAlert, Users, type LucideIcon } from "lucide-react";
import { can, getSettings, requireUser } from "@/server/auth";
import { messagingStatus } from "@/server/messaging";
import { overdueBackup } from "@/server/services/backups";
import { countUnsentReminders } from "@/server/services/reminders";
import { nextNumbers } from "@/server/services/settings";
import { listCatalogue } from "@/server/services/treatments";
import { storageStatus } from "@/server/storage";
import { NoAccess } from "@/components/no-access";
import { PageHeader } from "@/components/page-header";
import { formatClock, formatWorkingDays } from "@/lib/dates";
import { STAFF_ALERT_KEYS } from "@/lib/notifications";
import { CONFIGURABLE_ROLES, ROLE_LABELS } from "@/lib/permissions";
import { formatCode, formatLeadTime } from "@/lib/settings";
import { formatList, pluralize } from "@/lib/utils";

export const metadata: Metadata = { title: "Settings" };

type Section = { href: string; icon: LucideIcon; title: string; /** How it is set now. */ state: string; /** Something that needs attention, shown instead. */ problem?: string | null; show: boolean };

export default async function SettingsPage() {
  const user = await requireUser();
  const manage = can(user, "settings.manage");
  if (!manage && !can(user, "audit.view") && !can(user, "data.export")) return <NoAccess what="the clinic's settings" />;
  const [s, catalogue, next, unsent, overdue] = await Promise.all([getSettings(), listCatalogue(), nextNumbers(), countUnsentReminders(), overdueBackup()]);
  const messaging = messagingStatus();
  const storage = storageStatus();
  const offered = catalogue.filter((t) => t.isActive);
  const unpriced = offered.filter((t) => t.standardPrice === null).length;
  const changedRoles = CONFIGURABLE_ROLES.filter((role) => s.rolePermissions[role]);
  const channel = s.reminderChannel === "sms" ? "SMS" : "WhatsApp";

  const groups: { title: string; sections: Section[] }[] = [
    {
      title: "Clinic",
      sections: [
        { href: "/settings/clinic", icon: Building2, title: "Clinic profile", state: `${s.name}, ${s.phone}`, show: manage },
        { href: "/settings/hours", icon: Clock, title: "Hours & booking", state: `${formatWorkingDays(s.workingDays)}, ${formatClock(s.openingTime)} – ${formatClock(s.closingTime)}`, show: manage },
        {
          href: "/treatments/catalogue",
          icon: Stethoscope,
          title: "Treatments & prices",
          state: `${pluralize(offered.length, "treatment")} offered${unpriced ? `, ${unpriced} without a price` : ""}`,
          show: manage,
        },
      ],
    },
    {
      title: "Billing & documents",
      sections: [
        { href: "/settings/billing", icon: ReceiptText, title: "Billing & numbering", state: `${s.currency}, next invoice ${formatCode(s.invoicePrefix, next.invoice, s.invoicePadding)}`, show: manage },
        { href: "/settings/documents", icon: FileText, title: "Invoices & prescriptions", state: "Payment terms, footers and tooth numbers", show: manage },
      ],
    },
    {
      title: "Messages",
      sections: [
        {
          href: "/settings/messages",
          icon: MessageCircle,
          title: "Messages & reminders",
          state: s.remindersEnabled ? `Reminders by ${channel} ${formatList(s.reminderOffsetsMinutes.map(formatLeadTime))} before` : "Automatic reminders are off",
          problem: messaging.error ? "Sending is not set up correctly" : unsent > 0 ? "Reminders are not going out on time" : null,
          show: manage,
        },
        {
          href: "/settings/alerts",
          icon: Bell,
          title: "Staff alerts",
          state: s.staffAlerts.length === STAFF_ALERT_KEYS.length ? "All alerts are on" : s.staffAlerts.length ? `${s.staffAlerts.length} of ${STAFF_ALERT_KEYS.length} alerts are on` : "All alerts are off",
          show: manage,
        },
      ],
    },
    {
      title: "Access & data",
      sections: [
        {
          href: "/settings/roles",
          icon: Users,
          title: "Roles & permissions",
          state: changedRoles.length ? `Changed for ${formatList(changedRoles.map((role) => ROLE_LABELS[role]))}` : "Standard permissions for every role",
          show: user.role === "owner",
        },
        {
          href: "/settings/system",
          icon: ShieldCheck,
          title: "Security & system",
          state: `Signed out after ${pluralize(s.sessionIdleMinutes, "minute")} without use`,
          problem: storage.error ? "File storage is not set up correctly" : storage.ready ? null : "File storage is not set up",
          show: manage,
        },
        { href: "/settings/audit", icon: ScrollText, title: "Audit log", state: "Who changed, opened and exported what", show: can(user, "audit.view") },
        { href: "/settings/import", icon: FileUp, title: "Import patients", state: "The clinic's existing list, from Excel or CSV", show: manage },
        { href: "/settings/backup", icon: DatabaseBackup, title: "Backup", state: "A copy of everything on your own computer", problem: overdue && (overdue.last ? "The last one is more than a week old" : "There is none yet"), show: manage },
        { href: "/settings/export", icon: Download, title: "Export data", state: "Records as Excel and CSV files", show: can(user, "data.export") },
      ],
    },
  ];

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="Settings" description="How the clinic works in this system. Changes apply at once, for everyone." />
      <div className="space-y-8">
        {groups.map((group) => {
          const sections = group.sections.filter((section) => section.show);
          if (sections.length === 0) return null;
          return (
            <section key={group.title}>
              <h2 className="mb-3 text-sm font-semibold">{group.title}</h2>
              <ul className="grid gap-3 sm:grid-cols-2">
                {sections.map(({ href, icon: Icon, title, state, problem }) => (
                  <li key={href}>
                    <Link href={href} className="flex h-full items-start gap-3.5 rounded-xl border border-border bg-card p-4 shadow-card transition-colors hover:border-brand/50 hover:bg-accent/40">
                      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand">
                        <Icon className="size-[18px]" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm font-medium">{title}</span>
                        {problem ? (
                          <span className="mt-0.5 flex items-center gap-1.5 text-[13px] text-amber-700 dark:text-amber-300">
                            <TriangleAlert className="size-3.5 shrink-0" /> {problem}
                          </span>
                        ) : (
                          <span className="mt-0.5 block text-[13px] text-muted-foreground">{state}</span>
                        )}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
