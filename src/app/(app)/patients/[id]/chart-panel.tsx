"use client";
import Link from "@/components/link";
import { useState } from "react";
import { History, MousePointerClick } from "lucide-react";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Field, Form, SubmitButton, useSubmit } from "@/components/form";
import { ChartLegend, DentalChart, Segmented, ToothGlyph } from "@/components/dental-chart";
import { EmptyState } from "@/components/empty-state";
import { Table, TBody, TD, TH, THead, TR } from "@/components/table";
import { TreatmentSelect } from "@/components/treatment-select";
import { updateToothAction } from "@/server/actions/clinical";
import type { ChartEntry, ChartHistoryEntry, ToothTreatment, ToothUpdate } from "@/server/services/dental-chart";
import type { OpenPlanItem } from "@/server/services/treatment-plans";
import type { TreatmentOption } from "@/server/services/treatments";
import { formatDate, formatDateTime } from "@/lib/dates";
import { planItemStatusMeta, toothConditionMeta, treatmentRecordStatusMeta } from "@/lib/labels";
import { formatMoney, money } from "@/lib/money";
import {
  dentitionOf,
  formatSurfaces,
  SURFACE_CONDITIONS,
  SURFACES,
  surfaceLabels,
  TOOTH_CONDITIONS,
  toothLabel,
  toothName,
  type Dentition,
  type ToothConditionValue,
  type ToothNotation,
} from "@/lib/teeth";
import { cn } from "@/lib/utils";

type Props = {
  patientId: string;
  chart: Record<string, ChartEntry>;
  history: ChartHistoryEntry[];
  /** Procedures of open treatment plans that have not started. */
  planned: OpenPlanItem[];
  treatments: ToothTreatment[];
  catalogue: TreatmentOption[];
  currency: string;
  notation: ToothNotation;
  defaultDentition: Dentition;
  canEdit: boolean;
  timeZone: string;
};

function conditionLabel(c: string | null) {
  return c ? (toothConditionMeta[c]?.label ?? c) : "Not recorded";
}

export function ChartPanel({ patientId, chart, history, planned, treatments, catalogue, currency, notation: defaultNotation, defaultDentition, canEdit, timeZone }: Props) {
  const [dentition, setDentition] = useState<Dentition>(defaultDentition);
  const [notation, setNotation] = useState<ToothNotation>(defaultNotation);
  const [tooth, setTooth] = useState<string | null>(null);
  const present = TOOTH_CONDITIONS.filter((c) => c !== "healthy" && Object.values(chart).some((e) => e.condition === c));
  const plannedTeeth: Record<string, string[]> = {};
  for (const item of planned) for (const t of item.toothNumbers) (plannedTeeth[t] ??= []).push(item.description);
  const hasPlanned = Object.keys(plannedTeeth).length > 0;

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px] xl:grid-rows-[auto_1fr]">
      <Card className="min-w-0">
        <CardHeader className="flex-wrap items-center">
          <CardTitle>Dental chart</CardTitle>
          <div className="flex flex-wrap gap-2">
            <Segmented
              label="Dentition"
              value={dentition}
              onChange={setDentition}
              options={[
                { value: "permanent", label: "Adult" },
                { value: "primary", label: "Child" },
              ]}
            />
            <Segmented
              label="Tooth numbering"
              value={notation}
              onChange={setNotation}
              options={[
                { value: "FDI", label: "FDI" },
                { value: "Universal", label: "Universal" },
              ]}
            />
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          <DentalChart chart={chart} planned={plannedTeeth} dentition={dentition} notation={notation} selected={tooth ? [tooth] : []} onSelect={(t) => setTooth(t === tooth ? null : t)} />
          {present.length > 0 || hasPlanned ? (
            <ChartLegend conditions={present} hasPlanned={hasPlanned} />
          ) : (
            <p className="text-[13px] text-muted-foreground">Nothing recorded on the chart yet. {canEdit ? "Select a tooth to record a finding." : ""}</p>
          )}
        </CardContent>
      </Card>

      <Card className="h-fit xl:row-span-2">
        {tooth ? (
          <ToothPanel
            key={tooth}
            patientId={patientId}
            tooth={tooth}
            entry={chart[tooth]}
            history={history.filter((h) => h.tooth === tooth)}
            planned={planned.filter((p) => p.toothNumbers.includes(tooth))}
            treatments={treatments.filter((t) => t.toothNumbers.includes(tooth))}
            catalogue={catalogue}
            currency={currency}
            notation={notation}
            canEdit={canEdit}
            timeZone={timeZone}
          />
        ) : (
          <EmptyState icon={MousePointerClick} title="Select a tooth" description={canEdit ? "See its history, record a finding and plan the treatment it needs." : "See the tooth's condition, treatment and history."} />
        )}
      </Card>

      <Card className="h-fit min-w-0 overflow-hidden">
        <CardHeader className="justify-start pb-4">
          <History className="size-4 text-muted-foreground" />
          <CardTitle>Chart history</CardTitle>
        </CardHeader>
        {history.length === 0 ? (
          <p className="px-6 pb-6 text-[13px] text-muted-foreground">No entries yet. Every change to the chart is kept here permanently.</p>
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Date</TH>
                <TH>Tooth</TH>
                <TH>Change</TH>
                <TH>Source and notes</TH>
              </tr>
            </THead>
            <TBody>
              {history.map((h) => (
                <TR key={h.id}>
                  <TD className="whitespace-nowrap text-muted-foreground">
                    {formatDateTime(h.recordedAt, timeZone)}
                    <span className="block text-xs">{h.recordedBy}</span>
                  </TD>
                  <TD>
                    <button
                      type="button"
                      onClick={() => {
                        setDentition(dentitionOf(h.tooth));
                        setTooth(h.tooth);
                      }}
                      className="font-semibold tabular-nums text-brand hover:underline"
                    >
                      {toothLabel(h.tooth, notation)}
                    </button>
                  </TD>
                  <TD className="whitespace-nowrap">
                    <span className="text-muted-foreground">{conditionLabel(h.previousCondition)}</span> → <span className="font-medium">{conditionLabel(h.condition)}</span>
                    {h.surfaces.length > 0 && <span className="ml-1 text-muted-foreground">({formatSurfaces(h.surfaces)})</span>}
                  </TD>
                  <TD className="text-muted-foreground">
                    {h.treatmentName ?? "Chart entry"}
                    {h.notes && h.notes !== h.treatmentName && <span className="block text-xs">{h.notes}</span>}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </div>
  );
}

function ToothPanel({
  patientId,
  tooth,
  entry,
  history,
  planned,
  treatments,
  catalogue,
  currency,
  notation,
  canEdit,
  timeZone,
}: Pick<Props, "patientId" | "history" | "planned" | "treatments" | "catalogue" | "currency" | "notation" | "canEdit" | "timeZone"> & { tooth: string; entry: ChartEntry | undefined }) {
  const savedCondition: ToothConditionValue | "" = entry?.condition ?? "";
  const savedSurfaces: string[] = entry?.surfaces ?? [];
  const [condition, setCondition] = useState(savedCondition);
  const [surfaces, setSurfaces] = useState(savedSurfaces);
  const [notes, setNotes] = useState("");
  const [plan, setPlan] = useState({ treatmentId: "", estimatedCost: "" });
  const save = useSubmit((input: ToothUpdate) => updateToothAction(patientId, input), {
    onSuccess: () => {
      setNotes("");
      setPlan({ treatmentId: "", estimatedCost: "" });
    },
  });
  const surfaceCondition = condition !== "" && SURFACE_CONDITIONS.includes(condition);

  const submit = () => {
    const marked = surfaceCondition ? surfaces : [];
    const isFinding = condition !== savedCondition || marked.length !== savedSurfaces.length || marked.some((s) => !savedSurfaces.includes(s)) || notes.trim() !== "";
    save.submit({
      tooth,
      finding: isFinding ? { condition: condition as ToothConditionValue, surfaces: marked as (typeof SURFACES)[number][], notes } : null,
      planned: plan.treatmentId ? plan : null,
    });
  };

  return (
    <div>
      <div className="flex items-center gap-3 border-b border-border px-5 py-4">
        <ToothGlyph tooth={tooth} state={entry} isPlanned={planned.length > 0} className="size-11" />
        <div>
          <p className="text-[15px] font-semibold">Tooth {toothLabel(tooth, notation)}</p>
          <p className="text-xs text-muted-foreground">{toothName(tooth)}</p>
        </div>
      </div>
      <div className="space-y-1 border-b border-border px-5 py-4 text-[13px]">
        <p>
          <span className="text-muted-foreground">Current:</span> <span className="font-medium">{entry ? conditionLabel(entry.condition) : "Nothing recorded"}</span>
          {entry && entry.surfaces.length > 0 && <span className="text-muted-foreground"> · {formatSurfaces(entry.surfaces)}</span>}
        </p>
        {entry?.notes && <p className="text-muted-foreground">{entry.notes}</p>}
        {entry && <p className="text-xs text-muted-foreground">Updated {formatDateTime(entry.updatedAt, timeZone)}</p>}
      </div>

      {(planned.length > 0 || treatments.length > 0) && (
        <div className="border-b border-border px-5 py-4">
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Treatment</p>
          <ul className="space-y-3 text-[13px]">
            {planned.map((item) => (
              <li key={item.id}>
                <div className="flex items-start justify-between gap-2">
                  <span className="font-medium">{item.description}</span>
                  <StatusBadge meta={planItemStatusMeta} value={item.status} />
                </div>
                <p className="text-xs text-muted-foreground">
                  {item.planTitle} · {formatMoney(item.estimatedCost, currency)}
                </p>
                {canEdit && (
                  <Button variant="outline" size="xs" className="mt-1.5" asChild>
                    <Link href={`/treatments/record?patient=${patientId}&planItem=${item.id}`}>Record as done</Link>
                  </Button>
                )}
              </li>
            ))}
            {treatments.map((t) => (
              <li key={t.id}>
                <div className="flex items-start justify-between gap-2">
                  <span className="font-medium">{t.name}</span>
                  <StatusBadge meta={treatmentRecordStatusMeta} value={t.status} />
                </div>
                <p className="text-xs text-muted-foreground">
                  {formatDate(t.performedOn)} · {t.dentistName}
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}

      {canEdit && (
        <Form
          className="space-y-3 border-b border-border px-5 py-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <Field label="Condition" htmlFor="tooth-condition" error={save.error("finding.condition")}>
            <Select id="tooth-condition" value={condition} onChange={(e) => setCondition(e.target.value as ToothConditionValue)}>
              {!entry && <option value="">Not recorded</option>}
              {TOOTH_CONDITIONS.map((c) => (
                <option key={c} value={c}>
                  {toothConditionMeta[c].label}
                </option>
              ))}
            </Select>
          </Field>
          {surfaceCondition && (
            <Field label="Surfaces" hint="Leave all off to mark the whole tooth.">
              <div className="flex flex-wrap gap-1.5">
                {SURFACES.map((s) => {
                  const on = surfaces.includes(s);
                  return (
                    <button
                      key={s}
                      type="button"
                      title={surfaceLabels[s]}
                      aria-pressed={on}
                      onClick={() => setSurfaces((list) => (on ? list.filter((x) => x !== s) : [...list, s]))}
                      className={cn(
                        "h-8 w-9 rounded-md border text-xs font-semibold transition-colors",
                        on ? "border-brand bg-brand text-brand-foreground" : "border-border bg-card text-muted-foreground hover:bg-accent",
                      )}
                    >
                      {s}
                    </button>
                  );
                })}
              </div>
            </Field>
          )}
          <Field label="Notes" htmlFor="tooth-notes" error={save.error("finding.notes")}>
            <Textarea id="tooth-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Examination finding or reason for the correction" />
          </Field>
          <Field label="Plan a treatment" htmlFor="tooth-plan" error={save.error("planned.treatmentId")}>
            <TreatmentSelect
              id="tooth-plan"
              treatments={catalogue}
              placeholder="None"
              value={plan.treatmentId}
              onChange={(treatmentId) => {
                const price = catalogue.find((t) => t.id === treatmentId)?.standardPrice;
                setPlan({ treatmentId, estimatedCost: price ? money(price).toString() : "" });
              }}
            />
          </Field>
          {plan.treatmentId && (
            <Field label={`Estimate (${currency})`} htmlFor="tooth-estimate" required error={save.error("planned.estimatedCost")} hint="It joins the patient's proposed treatment plan.">
              <Input id="tooth-estimate" inputMode="decimal" value={plan.estimatedCost} onChange={(e) => setPlan((p) => ({ ...p, estimatedCost: e.target.value }))} />
            </Field>
          )}
          <SubmitButton pending={save.pending} variant="brand" className="w-full">
            Save
          </SubmitButton>
          <p className="text-xs text-muted-foreground">The previous entry stays in the history; nothing is overwritten.</p>
        </Form>
      )}

      <div className="px-5 py-4">
        <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Chart history</p>
        {history.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">No entries for this tooth.</p>
        ) : (
          <ol className="space-y-3">
            {history.map((h) => (
              <li key={h.id} className="text-[13px]">
                <p>
                  <span className="font-medium">{conditionLabel(h.condition)}</span>
                  {h.surfaces.length > 0 && <span className="text-muted-foreground"> · {formatSurfaces(h.surfaces)}</span>}
                  {h.treatmentName && <span className="text-muted-foreground"> · {h.treatmentName}</span>}
                </p>
                {h.notes && h.notes !== h.treatmentName && <p className="text-muted-foreground">{h.notes}</p>}
                <p className="text-xs text-muted-foreground">
                  {formatDateTime(h.recordedAt, timeZone)} · {h.recordedBy}
                </p>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
