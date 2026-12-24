import Link from "@/components/link";
import { ClipboardList } from "lucide-react";
import { can, type CurrentUser } from "@/server/auth";
import { listPatientPlans, type PatientPlan } from "@/server/services/treatment-plans";
import { listDentists } from "@/server/services/patients";
import { listActiveTreatments } from "@/server/services/treatments";
import { getChart } from "@/server/services/dental-chart";
import type { ClinicSettings } from "@/server/services/settings";
import { Card } from "@/components/ui/card";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/empty-state";
import { ageOn, formatDate, formatDateTime, today } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { planItemStatusMeta, planStatusMeta } from "@/lib/labels";
import { formatTeeth, type ToothNotation } from "@/lib/teeth";
import { PlanEditor, PlanItemToggle, PlanStatusActions, type PlanEditorContext } from "./plan-client";

export async function PlansTab({
  patientId,
  dateOfBirth,
  user,
  settings,
  active,
}: {
  patientId: string;
  dateOfBirth: string | null;
  user: CurrentUser;
  settings: ClinicSettings;
  active: boolean;
}) {
  const canEdit = active && can(user, "clinical.write");
  const [plans, dentists, treatments, chart] = await Promise.all([listPatientPlans(patientId), listDentists(), listActiveTreatments(), getChart(patientId)]);
  const age = dateOfBirth ? ageOn(dateOfBirth, today(settings.timezone)) : null;
  const context: PlanEditorContext = {
    patientId,
    dentists,
    treatments,
    chart: Object.fromEntries(chart.map((c) => [c.tooth, c])),
    notation: settings.toothNumbering as ToothNotation,
    defaultDentition: age !== null && age < 6 ? "primary" : "permanent",
    currency: settings.currency,
  };
  const create = canEdit ? <PlanEditor context={context} /> : null;

  if (plans.length === 0) {
    return (
      <Card>
        <EmptyState
          icon={ClipboardList}
          title="No treatment plans"
          description="Plan multi-step treatment with estimates the patient can review, then record each procedure as it is done."
          action={create}
        />
      </Card>
    );
  }
  return (
    <div className="space-y-4">
      {create && <div className="flex justify-end">{create}</div>}
      {plans.map((plan) => (
        <PlanCard key={plan.id} plan={plan} context={context} canEdit={canEdit} settings={settings} />
      ))}
    </div>
  );
}

function PlanCard({ plan, context, canEdit, settings }: { plan: PatientPlan; context: PlanEditorContext; canEdit: boolean; settings: ClinicSettings }) {
  const open = plan.status !== "completed" && plan.status !== "cancelled";
  const pct = plan.progress.total ? Math.round((plan.progress.done / plan.progress.total) * 100) : 0;
  const phases = [...new Set(plan.items.map((i) => i.phase))];
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[15px] font-semibold">{plan.title}</h3>
            <StatusBadge meta={planStatusMeta} value={plan.status} />
          </div>
          <p className="mt-1 text-[13px] text-muted-foreground">
            {[
              plan.dentistName,
              `Created ${formatDateTime(plan.createdAt, settings.timezone)}`,
              plan.acceptedAt ? `accepted ${formatDateTime(plan.acceptedAt, settings.timezone)}` : null,
              plan.completedAt ? `completed ${formatDateTime(plan.completedAt, settings.timezone)}` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canEdit && plan.status === "proposed" && <PlanEditor context={context} plan={plan} />}
          {canEdit && open && <PlanStatusActions planId={plan.id} status={plan.status} title={plan.title} />}
        </div>
      </div>

      <div className="grid gap-4 border-b border-border px-5 py-4 sm:grid-cols-3">
        <div>
          <p className="text-xs text-muted-foreground">Estimated cost</p>
          <p className="mt-0.5 text-[15px] font-semibold tabular-nums">{formatMoney(plan.estimate, settings.currency)}</p>
        </div>
        <div className="sm:col-span-2">
          <p className="text-xs text-muted-foreground">
            Progress · {plan.progress.done} of {plan.progress.total} procedures done
          </p>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-success transition-all" style={{ width: `${pct}%` }} />
          </div>
        </div>
      </div>

      <div className="divide-y divide-border">
        {phases.map((phase) => (
          <div key={phase} className="px-5 py-3">
            {phases.length > 1 && <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Phase {phase}</p>}
            <ul className="space-y-2">
              {plan.items
                .filter((i) => i.phase === phase)
                .map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className={`text-[13px] font-medium ${item.status === "cancelled" ? "text-muted-foreground line-through" : ""}`}>{item.description}</span>
                      {item.toothNumbers.length > 0 && <Badge tone="blue">Tooth {formatTeeth(item.toothNumbers, context.notation)}</Badge>}
                      <StatusBadge meta={planItemStatusMeta} value={item.status} />
                      {item.performedOn && <span className="text-xs text-muted-foreground">Done {formatDate(item.performedOn)}</span>}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[13px] tabular-nums text-muted-foreground">{formatMoney(item.estimatedCost, settings.currency)}</span>
                      {canEdit && open && item.status === "planned" && (
                        <Button variant="outline" size="xs" asChild>
                          <Link href={`/treatments/record?patient=${context.patientId}&planItem=${item.id}`}>Record</Link>
                        </Button>
                      )}
                      {canEdit && open && item.status === "planned" && <PlanItemToggle itemId={item.id} cancel />}
                      {canEdit && open && item.status === "cancelled" && !item.recordId && <PlanItemToggle itemId={item.id} cancel={false} />}
                    </div>
                  </li>
                ))}
            </ul>
          </div>
        ))}
      </div>
      {plan.notes && <p className="whitespace-pre-wrap border-t border-border px-5 py-3 text-[13px] text-muted-foreground">{plan.notes}</p>}
    </Card>
  );
}
