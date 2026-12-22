import type { Metadata } from "next";
import { can, getSettings, requireUser } from "@/server/auth";
import { FOLLOW_UP_VIEWS, followUpSummary } from "@/server/services/followups";
import { listDentists } from "@/server/services/patients";
import { listActiveTreatments } from "@/server/services/treatments";
import { PageHeader } from "@/components/page-header";
import { NoAccess } from "@/components/no-access";
import { LinkTabs } from "@/components/link-tabs";
import { StatCard } from "@/components/stat-card";
import { today as todayIn } from "@/lib/dates";
import { filteredHref, flatParams, readEnum, readParam } from "@/lib/search-params";
import { NewFollowUpButton, NewFollowUpByLink, type FollowUpFormContext } from "./follow-up-actions";
import { FollowUpList } from "./follow-up-list";
import { RecallList } from "./recall-list";

export const metadata: Metadata = { title: "Follow-ups" };

const VIEWS = [...FOLLOW_UP_VIEWS, "recall"] as const;
type View = (typeof VIEWS)[number];

export default async function FollowUpsPage({ searchParams }: PageProps<"/follow-ups">) {
  const user = await requireUser();
  if (!can(user, "followups.manage")) return <NoAccess what="follow-ups" />;
  const [settings, sp] = await Promise.all([getSettings(), searchParams]);
  const today = todayIn(settings.timezone);
  const view = readEnum(sp, "view", VIEWS) ?? "attention";
  const [summary, dentists, treatments] = await Promise.all([followUpSummary(today, settings.timezone), listDentists(), listActiveTreatments()]);
  const context: FollowUpFormContext = { dentists, treatments, today };
  const { q, priority, dentist } = flatParams(sp);
  const viewHref = (key: View) => filteredHref("/follow-ups", { q, priority: key === "recall" ? undefined : priority, dentist, view: key === "attention" ? undefined : key });
  const list = { sp, settings, context, canBook: can(user, "appointments.manage") };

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
          { key: "recall", label: "Recall", href: viewHref("recall") },
          { key: "completed", label: "Completed", href: viewHref("completed") },
          { key: "cancelled", label: "Cancelled", href: viewHref("cancelled") },
        ]}
      />
      {view === "recall" ? <RecallList {...list} canMarkInactive={can(user, "patients.edit")} /> : <FollowUpList {...list} view={view} />}
    </>
  );
}
