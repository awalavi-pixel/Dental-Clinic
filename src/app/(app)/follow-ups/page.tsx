import Link from "next/link";
import type { Metadata } from "next";
import { BellRing } from "lucide-react";
import { can, getSettings, requireUser } from "@/server/auth";
import { FOLLOW_UPS_PAGE_SIZE, FOLLOW_UP_VIEWS, followUpSummary, listFollowUps, type FollowUpView } from "@/server/services/followups";
import { listDentists } from "@/server/services/patients";
import { listActiveTreatments } from "@/server/services/treatments";
import { PageHeader } from "@/components/page-header";
import { NoAccess } from "@/components/no-access";
import { LinkTabs } from "@/components/link-tabs";
import { StatCard } from "@/components/stat-card";
import { Card } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/empty-state";
import { Pagination } from "@/components/pagination";
import { Table, TBody, TD, TH, THead, TR } from "@/components/table";
import { ClearFilters, SearchParamInput, SelectParam } from "@/components/url-filters";
import { PRIORITIES } from "@/lib/billing";
import { formatDate, formatDateTime, formatRelative, today as todayIn } from "@/lib/dates";
import { followUpDisplayMeta, followUpDisplayStatus, priorityMeta } from "@/lib/labels";
import { filteredHref, flatParams, readEnum, readPage, readParam, readUuid } from "@/lib/search-params";
import { fillTemplate, internationalNumber, pluralize } from "@/lib/utils";
import { FollowUpRowActions, NewFollowUpButton, NewFollowUpByLink, type FollowUpFormContext } from "./follow-up-actions";
import { DueText } from "@/components/due-text";

export const metadata: Metadata = { title: "Follow-ups" };

const EMPTY: Record<FollowUpView, { title: string; description: string }> = {
  attention: { title: "Nothing needs attention", description: "No follow-up is due today or overdue." },
  upcoming: { title: "No upcoming follow-ups", description: "Follow-ups scheduled after today appear here." },
  completed: { title: "No completed follow-ups", description: "Follow-ups marked done or booked as appointments appear here." },
  cancelled: { title: "No cancelled follow-ups", description: "Cancelled follow-ups are kept here with their reason." },
};

export default async function FollowUpsPage({ searchParams }: PageProps<"/follow-ups">) {
  const user = await requireUser();
  if (!can(user, "followups.manage")) return <NoAccess what="follow-ups" />;
  const [settings, sp] = await Promise.all([getSettings(), searchParams]);
  const today = todayIn(settings.timezone);
  const view = readEnum(sp, "view", FOLLOW_UP_VIEWS) ?? "attention";
  const page = readPage(sp);
  const [{ rows, total }, summary, dentists, treatments] = await Promise.all([
    listFollowUps({ view, q: readParam(sp, "q")?.slice(0, 100), dentistId: readUuid(sp, "dentist"), priority: readEnum(sp, "priority", PRIORITIES), page }, today),
    followUpSummary(today, settings.timezone),
    listDentists(),
    listActiveTreatments(),
  ]);
  const context: FollowUpFormContext = { dentists, treatments, today };
  const pending = view === "attention" || view === "upcoming";
  const canBook = can(user, "appointments.manage");
  const { q, priority, dentist } = flatParams(sp);
  const filtered = Boolean(q || priority || dentist);
  const viewHref = (key: FollowUpView) => filteredHref("/follow-ups", { q, priority, dentist, view: key === "attention" ? undefined : key });

  return (
    <>
      <PageHeader
        title="Follow-ups"
        description="Patients the clinic should contact after treatment. Message them, book their visit, or record what happened."
        actions={<NewFollowUpButton patient={null} context={context} />}
      />
      {readParam(sp, "new") && <NewFollowUpByLink context={context} closeHref={viewHref(view)} />}
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Overdue" value={String(summary.overdue)} tone={summary.overdue ? "red" : undefined} hint="Past their due date" />
        <StatCard label="Due today" value={String(summary.dueToday)} tone={summary.dueToday ? "amber" : undefined} />
        <StatCard label="Next 7 days" value={String(summary.nextWeek)} />
        <StatCard label="Completed this month" value={String(summary.completedThisMonth)} tone={summary.completedThisMonth ? "green" : undefined} />
      </div>
      <LinkTabs
        className="mb-6"
        active={view}
        tabs={[
          { key: "attention", label: "Needs attention", href: viewHref("attention"), count: summary.overdue + summary.dueToday },
          { key: "upcoming", label: "Upcoming", href: viewHref("upcoming") },
          { key: "completed", label: "Completed", href: viewHref("completed") },
          { key: "cancelled", label: "Cancelled", href: viewHref("cancelled") },
        ]}
      />

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-2 border-b border-border p-4 lg:flex-row lg:items-center">
          <SearchParamInput placeholder="Patient, phone or reason" className="lg:max-w-xs" />
          <div className="flex flex-wrap items-center gap-2">
            <SelectParam name="priority" placeholder="Any priority" options={PRIORITIES.map((p) => ({ value: p, label: priorityMeta[p].label }))} />
            <SelectParam name="dentist" placeholder="All dentists" options={dentists.map((d) => ({ value: d.id, label: d.fullName }))} />
            <ClearFilters keys={["q", "priority", "dentist"]} />
          </div>
        </div>
        {rows.length === 0 ? (
          <EmptyState icon={BellRing} {...(filtered ? { title: "No follow-ups match here", description: "Look under the other tabs, try another search or clear the filters." } : EMPTY[view])} />
        ) : (
          <>
            <Table>
              <THead>
                <tr>
                  <TH>Patient</TH>
                  <TH>Follow-up</TH>
                  <TH>Due</TH>
                  {pending ? (
                    <>
                      <TH>Last contact</TH>
                      <TH />
                    </>
                  ) : (
                    <TH>Outcome</TH>
                  )}
                </tr>
              </THead>
              <TBody>
                {rows.map((f) => {
                  const display = followUpDisplayStatus(f, today);
                  const message = fillTemplate(settings.whatsappFollowUpTemplate, {
                    patient: f.patientName,
                    clinic: settings.name,
                    reason: f.reason,
                    date: formatDate(f.dueDate, "long"),
                    phone: settings.phone,
                  });
                  return (
                    <TR key={f.id}>
                      <TD className="whitespace-nowrap">
                        <Link href={`/patients/${f.patientId}?tab=appointments`} className="font-medium hover:text-brand">
                          {f.patientName}
                        </Link>
                        <span className="block text-xs text-muted-foreground">
                          <span className="font-mono">{f.patientCode}</span> · {f.phone}
                        </span>
                      </TD>
                      <TD className="min-w-56 max-w-md">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium">{f.reason}</span>
                          {f.priority !== "normal" && <StatusBadge meta={priorityMeta} value={f.priority} />}
                        </div>
                        <span className="block text-xs text-muted-foreground">{[f.treatmentName, f.dentistName].filter(Boolean).join(" · ") || "Any dentist"}</span>
                        {f.notes && <span className="block truncate text-xs text-muted-foreground" title={f.notes}>{f.notes}</span>}
                      </TD>
                      <TD className="whitespace-nowrap">
                        {formatDate(f.dueDate)}
                        <span className="block text-xs">
                          {pending ? <DueText dueDate={f.dueDate} today={today} /> : <StatusBadge meta={followUpDisplayMeta} value={display} />}
                        </span>
                      </TD>
                      {pending ? (
                        <>
                          <TD className="whitespace-nowrap text-muted-foreground">
                            {f.lastContactedAt ? formatRelative(f.lastContactedAt, settings.timezone) : "Not contacted"}
                            {f.contactCount > 0 && <span className="block text-xs">{pluralize(f.contactCount, "contact")}</span>}
                          </TD>
                          <TD>
                            <FollowUpRowActions
                              followUp={{ id: f.id, patientId: f.patientId, patientName: f.patientName, dueDate: f.dueDate, reason: f.reason, priority: f.priority, notes: f.notes, dentistId: f.dentistId, treatmentId: f.treatmentId }}
                              whatsapp={{ message, chatUrl: `https://wa.me/${internationalNumber(f.whatsapp ?? f.phone)}?text=${encodeURIComponent(message)}` }}
                              canBook={canBook}
                              context={context}
                            />
                          </TD>
                        </>
                      ) : (
                        <TD className="min-w-56 max-w-md">
                          <span className="text-muted-foreground">{f.outcome}</span>
                          <span className="block text-xs text-muted-foreground">
                            {f.status === "completed"
                              ? `${formatDateTime(f.completedAt, settings.timezone)}${f.completedByName ? ` by ${f.completedByName}` : ""}`
                              : `Cancelled ${formatDateTime(f.cancelledAt, settings.timezone)}`}
                          </span>
                        </TD>
                      )}
                    </TR>
                  );
                })}
              </TBody>
            </Table>
            <Pagination page={page} pageSize={FOLLOW_UPS_PAGE_SIZE} total={total} params={flatParams(sp)} basePath="/follow-ups" />
          </>
        )}
      </Card>
    </>
  );
}
