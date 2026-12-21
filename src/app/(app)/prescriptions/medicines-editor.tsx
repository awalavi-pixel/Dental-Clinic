"use client";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/form";

export type MedicineRow = { key: number; medicine: string; dosage: string; frequency: string; duration: string; instructions: string };
export type MedicineValues = Omit<MedicineRow, "key">;

// Row keys are for React only: DOM ids use the row's position, which the server and the browser agree on.
let keySeq = 1;
export const medicineRow = (values: Partial<MedicineValues> = {}): MedicineRow => ({
  key: keySeq++,
  medicine: values.medicine ?? "",
  dosage: values.dosage ?? "",
  frequency: values.frequency ?? "",
  duration: values.duration ?? "",
  instructions: values.instructions ?? "",
});

export const isBlank = (r: MedicineRow) => ![r.medicine, r.dosage, r.frequency, r.duration, r.instructions].some((v) => v.trim());

/** The rows to submit: completely empty rows are left out. */
export const filledMedicines = (rows: MedicineRow[]): MedicineValues[] =>
  rows.filter((r) => !isBlank(r)).map(({ medicine, dosage, frequency, duration, instructions }) => ({ medicine, dosage, frequency, duration, instructions }));

// Wording suggestions only; the prescriber types whatever applies.
const FREQUENCIES = ["Once a day", "Twice a day", "Three times a day", "Four times a day", "Every 8 hours", "Every 12 hours", "At bedtime", "When needed"];
const DURATIONS = ["1 day", "3 days", "5 days", "7 days", "10 days", "14 days"];
const INSTRUCTIONS = ["After meals", "Before meals", "With water", "Rinse and spit, do not swallow", "Apply on the affected area"];

/**
 * Medicines of a prescription or template. `suggestions` are medicines this clinic has prescribed
 * before; `error(path)` reads field errors such as "items.0.medicine" (indexes count filled rows).
 */
export function MedicinesEditor({
  rows,
  onChange,
  suggestions,
  error,
}: {
  rows: MedicineRow[];
  onChange: (rows: MedicineRow[]) => void;
  suggestions: string[];
  error: (path: string) => string | undefined;
}) {
  const update = (key: number, patch: Partial<MedicineValues>) => onChange(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  // Submitted indexes skip empty rows, so map each row to the index its errors come back under.
  const submittedIndex = new Map(rows.filter((r) => !isBlank(r)).map((r, i) => [r.key, i]));

  return (
    <div className="space-y-3">
      <datalist id="rx-medicines">
        {suggestions.map((m) => (
          <option key={m} value={m} />
        ))}
      </datalist>
      <datalist id="rx-frequencies">
        {FREQUENCIES.map((v) => (
          <option key={v} value={v} />
        ))}
      </datalist>
      <datalist id="rx-durations">
        {DURATIONS.map((v) => (
          <option key={v} value={v} />
        ))}
      </datalist>
      <datalist id="rx-instructions">
        {INSTRUCTIONS.map((v) => (
          <option key={v} value={v} />
        ))}
      </datalist>
      {rows.map((r, n) => {
        const index = submittedIndex.get(r.key);
        const err = (field: string) => (index === undefined ? undefined : error(`items.${index}.${field}`));
        return (
          <div key={r.key} className="rounded-xl border border-border p-4">
            <div className="flex items-start gap-3">
              <span className="mt-7 flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold tabular-nums">{n + 1}</span>
              <div className="grid min-w-0 flex-1 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_minmax(0,1fr)]">
                <Field label="Medicine" htmlFor={`m-${n}`} error={err("medicine")} className="sm:col-span-3">
                  <Input id={`m-${n}`} list="rx-medicines" value={r.medicine} onChange={(e) => update(r.key, { medicine: e.target.value })} placeholder="Name and strength" autoComplete="off" />
                </Field>
                <Field label="Dose" htmlFor={`ds-${n}`} error={err("dosage")}>
                  <Input id={`ds-${n}`} value={r.dosage} onChange={(e) => update(r.key, { dosage: e.target.value })} placeholder="e.g. 1 tablet" />
                </Field>
                <Field label="How often" htmlFor={`f-${n}`} error={err("frequency")}>
                  <Input id={`f-${n}`} list="rx-frequencies" value={r.frequency} onChange={(e) => update(r.key, { frequency: e.target.value })} autoComplete="off" />
                </Field>
                <Field label="For" htmlFor={`du-${n}`} error={err("duration")}>
                  <Input id={`du-${n}`} list="rx-durations" value={r.duration} onChange={(e) => update(r.key, { duration: e.target.value })} autoComplete="off" />
                </Field>
                <Field label="Instructions" htmlFor={`in-${n}`} error={err("instructions")} className="sm:col-span-3">
                  <Input id={`in-${n}`} list="rx-instructions" value={r.instructions} onChange={(e) => update(r.key, { instructions: e.target.value })} autoComplete="off" />
                </Field>
              </div>
              <Button variant="ghost" size="icon" className="mt-6" aria-label={`Remove medicine ${n + 1}`} onClick={() => onChange(rows.filter((x) => x.key !== r.key))}>
                <Trash2 />
              </Button>
            </div>
          </div>
        );
      })}
      <Button variant="outline" size="sm" onClick={() => onChange([...rows, medicineRow()])} disabled={rows.length >= 30}>
        <Plus /> Add medicine
      </Button>
      {error("items") && <p className="text-xs text-danger">{error("items")}</p>}
    </div>
  );
}
