"use client";
import { useState } from "react";
import { CircleCheck, ClipboardPlus, Pencil, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Field, SubmitButton, useAction, useSubmit } from "@/components/form";
import { TeethPicker } from "@/components/teeth-picker";
import { TreatmentSelect } from "@/components/treatment-select";
import type { ToothState } from "@/components/dental-chart";
import { savePlanAction, setPlanItemCancelledAction, setPlanStatusAction } from "@/server/actions/clinical";
import type { PatientPlan, PlanFormInput } from "@/server/services/treatment-plans";
import type { TreatmentOption } from "@/server/services/treatments";
import { formatMoney, money, sum } from "@/lib/money";
import type { Dentition, ToothNotation } from "@/lib/teeth";

export type PlanEditorContext = {
  patientId: string;
  dentists: { id: string; fullName: string }[];
  treatments: TreatmentOption[];
  chart: Record<string, ToothState>;
  notation: ToothNotation;
  defaultDentition: Dentition;
  currency: string;
};

type ItemDraft = { key: number; treatmentId: string; description: string; teeth: string[]; estimatedCost: string; phase: string; costTouched: boolean };

// Row keys are for React only: DOM ids use the row's position, which the server and the browser agree on.
let nextKey = 1;
const blankItem = (): ItemDraft => ({ key: nextKey++, treatmentId: "", description: "", teeth: [], estimatedCost: "", phase: "1", costTouched: false });

function validAmount(v: string) {
  return /^\d{1,12}(\.\d{1,2})?$/.test(v.replace(/,/g, "").trim());
}

export function PlanEditor({ context, plan }: { context: PlanEditorContext; plan?: PatientPlan }) {
  const [open, setOpen] = useState(false);
  const initial = () => ({
    title: plan?.title ?? "",
    dentistId: plan?.dentistId ?? "",
    notes: plan?.notes ?? "",
    items: plan
      ? plan.items.map((i) => ({ key: nextKey++, treatmentId: i.treatmentId ?? "", description: i.description, teeth: i.toothNumbers, estimatedCost: money(i.estimatedCost).toString(), phase: String(i.phase), costTouched: true }))
      : [blankItem()],
  });
  const [state, setState] = useState(initial);
  const save = useSubmit((input: PlanFormInput) => savePlanAction(plan ? { planId: plan.id } : { patientId: context.patientId }, input), { onSuccess: () => setOpen(false) });
  const byId = new Map(context.treatments.map((t) => [t.id, t]));

  const updateItem = (key: number, patch: Partial<ItemDraft>) =>
    setState((s) => ({
      ...s,
      items: s.items.map((item) => {
        if (item.key !== key) return item;
        const next = { ...item, ...patch };
        const treatment = byId.get(next.treatmentId);
        if (patch.treatmentId !== undefined) {
          const previous = byId.get(item.treatmentId);
          if (!next.description || next.description === previous?.name) next.description = treatment?.name ?? "";
        }
        if (!next.costTouched && treatment?.standardPrice && (patch.treatmentId !== undefined || patch.teeth !== undefined)) {
          next.estimatedCost = money(treatment.standardPrice).times(Math.max(1, treatment.requiresTooth ? next.teeth.length : 1)).toFixed(0);
        }
        return next;
      }),
    }));

  const total = sum(state.items.filter((i) => validAmount(i.estimatedCost)).map((i) => i.estimatedCost.replace(/,/g, "")));

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setState(initial());
      }}
    >
      <DialogTrigger asChild>
        {plan ? (
          <Button variant="outline" size="sm">
            <Pencil /> Edit
          </Button>
        ) : (
          <Button variant="brand" size="sm">
            <ClipboardPlus /> New treatment plan
          </Button>
        )}
      </DialogTrigger>
      <DialogContent size="xl">
        <form
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(e) => {
            e.preventDefault();
            save.submit({
              title: state.title,
              dentistId: state.dentistId,
              notes: state.notes,
              items: state.items.map((i) => ({ treatmentId: i.treatmentId, description: i.description, teeth: i.teeth, estimatedCost: i.estimatedCost, phase: i.phase })),
            });
          }}
        >
          <DialogHeader>
            <DialogTitle>{plan ? "Edit treatment plan" : "New treatment plan"}</DialogTitle>
            <DialogDescription>List the procedures the dentist proposes, with an estimate for each. Estimates are not invoices.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Plan title" htmlFor="plan-title" required error={save.error("title")}>
                <Input id="plan-title" value={state.title} onChange={(e) => setState((s) => ({ ...s, title: e.target.value }))} placeholder="e.g. Full mouth rehabilitation" />
              </Field>
              <Field label="Dentist" htmlFor="plan-dentist" error={save.error("dentistId")}>
                <Select id="plan-dentist" value={state.dentistId} onChange={(e) => setState((s) => ({ ...s, dentistId: e.target.value }))}>
                  <option value="">Not assigned</option>
                  {context.dentists.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.fullName}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>

            <div className="space-y-3">
              {state.items.map((item, index) => (
                <div key={item.key} className="rounded-xl border border-border p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <p className="text-[13px] font-semibold">Procedure {index + 1}</p>
                    {state.items.length > 1 && (
                      <Button variant="ghost" size="icon-sm" aria-label={`Remove procedure ${index + 1}`} onClick={() => setState((s) => ({ ...s, items: s.items.filter((i) => i.key !== item.key) }))}>
                        <Trash2 />
                      </Button>
                    )}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-[1fr_1fr_140px_90px]">
                    <Field label="Treatment" htmlFor={`pi-t-${index}`} error={save.error(`items.${index}.treatmentId`)}>
                      <TreatmentSelect id={`pi-t-${index}`} treatments={context.treatments} value={item.treatmentId} onChange={(id) => updateItem(item.key, { treatmentId: id })} />
                    </Field>
                    <Field label="Description" htmlFor={`pi-d-${index}`} required error={save.error(`items.${index}.description`)}>
                      <Input id={`pi-d-${index}`} value={item.description} onChange={(e) => updateItem(item.key, { description: e.target.value })} />
                    </Field>
                    <Field label={`Estimate (${context.currency})`} htmlFor={`pi-c-${index}`} required error={save.error(`items.${index}.estimatedCost`)}>
                      <Input id={`pi-c-${index}`} inputMode="decimal" value={item.estimatedCost} onChange={(e) => updateItem(item.key, { estimatedCost: e.target.value, costTouched: true })} />
                    </Field>
                    <Field label="Phase" htmlFor={`pi-p-${index}`}>
                      <Select id={`pi-p-${index}`} value={item.phase} onChange={(e) => updateItem(item.key, { phase: e.target.value })}>
                        {[1, 2, 3, 4, 5].map((p) => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  </div>
                  <div className="mt-3">
                    <TeethPicker value={item.teeth} onChange={(teeth) => updateItem(item.key, { teeth })} chart={context.chart} notation={context.notation} defaultDentition={context.defaultDentition} />
                  </div>
                </div>
              ))}
              <Button variant="outline" size="sm" onClick={() => setState((s) => ({ ...s, items: [...s.items, blankItem()] }))}>
                <Plus /> Add procedure
              </Button>
              {save.error("items") && <p className="text-xs text-danger">{save.error("items")}</p>}
            </div>

            <Field label="Notes for the patient file" htmlFor="plan-notes" error={save.error("notes")}>
              <Textarea id="plan-notes" rows={2} value={state.notes} onChange={(e) => setState((s) => ({ ...s, notes: e.target.value }))} placeholder="Alternatives discussed, sequence, precautions…" />
            </Field>
          </DialogBody>
          <DialogFooter className="justify-between">
            <p className="text-[13px]">
              Total estimate <span className="font-semibold tabular-nums">{formatMoney(total, context.currency)}</span>
            </p>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <SubmitButton pending={save.pending} variant="brand">
                {plan ? "Save plan" : "Create plan"}
              </SubmitButton>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function PlanStatusActions({ planId, status, title }: { planId: string; status: string; title: string }) {
  const action = useAction(setPlanStatusAction);
  return (
    <>
      {status === "proposed" && (
        <Button variant="brand" size="sm" disabled={action.pending} onClick={() => action.execute(planId, "accepted")}>
          <CircleCheck /> Patient accepted
        </Button>
      )}
      {(status === "accepted" || status === "in_progress") && (
        <ConfirmDialog
          title={`Complete "${title}"?`}
          description="Procedures that were not started are marked as cancelled. Completed work stays on record."
          confirmLabel="Complete plan"
          onConfirm={() => action.execute(planId, "completed")}
        >
          <Button variant="outline" size="sm" disabled={action.pending}>
            <CircleCheck /> Complete
          </Button>
        </ConfirmDialog>
      )}
      <ConfirmDialog
        title={`Cancel "${title}"?`}
        description="The plan stays in the patient file as cancelled. Treatment already recorded is not affected."
        confirmLabel="Cancel plan"
        destructive
        onConfirm={() => action.execute(planId, "cancelled")}
      >
        <Button variant="ghost" size="sm" disabled={action.pending}>
          <X /> Cancel plan
        </Button>
      </ConfirmDialog>
    </>
  );
}

export function PlanItemToggle({ itemId, cancel }: { itemId: string; cancel: boolean }) {
  const action = useAction(setPlanItemCancelledAction);
  return (
    <Button variant="ghost" size="xs" disabled={action.pending} onClick={() => action.execute(itemId, cancel)} aria-label={cancel ? "Cancel procedure" : "Restore procedure"}>
      {cancel ? <X /> : <RotateCcw />}
      {cancel ? "Cancel" : "Restore"}
    </Button>
  );
}
