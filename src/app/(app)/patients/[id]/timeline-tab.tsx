import Link from "@/components/link";
import { History } from "lucide-react";
import { can, type CurrentUser } from "@/server/auth";
import { listPatientTimeline } from "@/server/services/audit";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/empty-state";
import { formatDateTime } from "@/lib/dates";

const ACTION_DOT: Record<string, string> = {
  patient: "bg-brand",
  appointment: "bg-violet-500",
  visit: "bg-cyan-500",
  treatment: "bg-emerald-500",
  invoice: "bg-amber-500",
  payment: "bg-emerald-600",
  prescription: "bg-sky-500",
  lab: "bg-teal-500",
  document: "bg-slate-500",
  followup: "bg-orange-500",
};

const LIMIT = 200;

export async function TimelineTab({ patientId, user, timeZone }: { patientId: string; user: CurrentUser; timeZone: string }) {
  const events = await listPatientTimeline(patientId, user, LIMIT);
  if (events.length === 0) {
    return (
      <Card>
        <EmptyState icon={History} title="No activity yet" />
      </Card>
    );
  }
  return (
    <Card className="px-5 py-5">
      <ol className="relative space-y-5 before:absolute before:bottom-2 before:left-[5px] before:top-2 before:w-px before:bg-border">
        {events.map((e) => (
          <li key={e.id} className="relative flex gap-4 pl-6">
            <span className={`absolute left-0 top-1.5 size-[11px] rounded-full ring-4 ring-card ${ACTION_DOT[e.action.split(".")[0]] ?? "bg-slate-400"}`} />
            <div className="min-w-0">
              <p className="text-[13px]">{e.summary}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {formatDateTime(e.at, timeZone)} · {e.staffName ?? "System"}
              </p>
            </div>
          </li>
        ))}
      </ol>
      {events.length === LIMIT && <p className="mt-5 text-xs text-muted-foreground">Showing the latest {LIMIT} events. The full history is in the audit log.</p>}
      {can(user, "audit.view") && (
        <Link href={`/settings/audit?patient=${patientId}`} className="mt-5 inline-block text-[13px] font-medium text-brand hover:underline">
          Open in the audit log
        </Link>
      )}
    </Card>
  );
}
