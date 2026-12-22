"use client";
import { useState } from "react";
import { History, MousePointerClick } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, Textarea } from "@/components/ui/input";
import { Field, Form, SubmitButton, useSubmit } from "@/components/form";
import { ChartLegend, DentalChart, Segmented, ToothGlyph } from "@/components/dental-chart";
import { EmptyState } from "@/components/empty-state";
import { Table, TBody, TD, TH, THead, TR } from "@/components/table";
import { updateToothAction } from "@/server/actions/clinical";
import type { ChartEntry, ChartHistoryEntry, ToothUpdate } from "@/server/services/dental-chart";
import { formatDateTime } from "@/lib/dates";
import { toothConditionMeta } from "@/lib/labels";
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
  notation: ToothNotation;
  defaultDentition: Dentition;
  canEdit: boolean;
  timeZone: string;
};

function conditionLabel(c: string | null) {
  return c ? (toothConditionMeta[c]?.label ?? c) : "Not recorded";
}

export function ChartPanel({ patientId, chart, history, notation: defaultNotation, defaultDentition, canEdit, timeZone }: Props) {
  const [dentition, setDentition] = useState<Dentition>(defaultDentition);
  const [notation, setNotation] = useState<ToothNotation>(defaultNotation);
  const [tooth, setTooth] = useState<string | null>(null);
  const present = TOOTH_CONDITIONS.filter((c) => c !== "healthy" && Object.values(chart).some((e) => e.condition === c));

  return (
    <div className="space-y-6">
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Card>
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
            <DentalChart chart={chart} dentition={dentition} notation={notation} selected={tooth ? [tooth] : []} onSelect={(t) => setTooth(t === tooth ? null : t)} />
            {present.length > 0 ? (
              <ChartLegend conditions={present} />
            ) : (
              <p className="text-[13px] text-muted-foreground">Nothing recorded on the chart yet. {canEdit ? "Select a tooth to record a finding." : ""}</p>
            )}
          </CardContent>
        </Card>

        <Card className="h-fit">
          {tooth ? (
            <ToothPanel
              key={tooth}
              patientId={patientId}
              tooth={tooth}
              entry={chart[tooth]}
              history={history.filter((h) => h.tooth === tooth)}
              notation={notation}
              canEdit={canEdit}
              timeZone={timeZone}
            />
          ) : (
            <EmptyState icon={MousePointerClick} title="Select a tooth" description={canEdit ? "See its history and record a finding or correction." : "See the tooth's condition and history."} />
          )}
        </Card>
      </div>

      <Card className="overflow-hidden">
        <CardHeader className="justify-start">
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
                <TH>Source</TH>
                <TH>Notes</TH>
                <TH>By</TH>
              </tr>
            </THead>
            <TBody>
              {history.map((h) => (
                <TR key={h.id}>
                  <TD className="whitespace-nowrap text-muted-foreground">{formatDateTime(h.recordedAt, timeZone)}</TD>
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
                  <TD className="text-muted-foreground">{h.treatmentName ?? "Chart entry"}</TD>
                  <TD className="max-w-64 truncate text-muted-foreground">{h.notes}</TD>
                  <TD className="whitespace-nowrap text-muted-foreground">{h.recordedBy}</TD>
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
  notation,
  canEdit,
  timeZone,
}: {
  patientId: string;
  tooth: string;
  entry: ChartEntry | undefined;
  history: ChartHistoryEntry[];
  notation: ToothNotation;
  canEdit: boolean;
  timeZone: string;
}) {
  const [condition, setCondition] = useState<ToothConditionValue>((entry?.condition as ToothConditionValue) ?? "healthy");
  const [surfaces, setSurfaces] = useState<string[]>(entry?.surfaces ?? []);
  const [notes, setNotes] = useState("");
  const save = useSubmit((input: ToothUpdate) => updateToothAction(patientId, input), { onSuccess: () => setNotes("") });
  const surfaceCondition = SURFACE_CONDITIONS.includes(condition);

  return (
    <div>
      <div className="flex items-center gap-3 border-b border-border px-5 py-4">
        <ToothGlyph tooth={tooth} state={entry} className="size-11" />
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

      {canEdit && (
        <Form
          className="space-y-3 border-b border-border px-5 py-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.submit({ tooth, condition, surfaces: surfaceCondition ? (surfaces as ToothUpdate["surfaces"]) : [], notes });
          }}
        >
          <Field label="Condition" htmlFor="tooth-condition" error={save.error("condition")}>
            <Select id="tooth-condition" value={condition} onChange={(e) => setCondition(e.target.value as ToothConditionValue)}>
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
          <Field label="Notes" htmlFor="tooth-notes" error={save.error("notes")}>
            <Textarea id="tooth-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Examination finding or reason for the correction" />
          </Field>
          <SubmitButton pending={save.pending} variant="brand" className="w-full">
            Save to chart
          </SubmitButton>
          <p className="text-xs text-muted-foreground">The previous entry stays in the history; nothing is overwritten.</p>
        </Form>
      )}

      <div className="px-5 py-4">
        <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">History</p>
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
