"use client";
import { Select } from "./ui/input";
import { treatmentCategoryLabels } from "@/lib/labels";
import type { TreatmentOption } from "@/server/services/treatments";

/** Catalogue treatments grouped by category. */
export function TreatmentSelect({ treatments, value, onChange, id, invalid }: { treatments: TreatmentOption[]; value: string; onChange: (id: string) => void; id?: string; invalid?: boolean }) {
  const categories = [...new Set(treatments.map((t) => t.category))];
  return (
    <Select id={id} value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={invalid || undefined}>
      <option value="">Select treatment…</option>
      {categories.map((c) => (
        <optgroup key={c} label={treatmentCategoryLabels[c] ?? c}>
          {treatments
            .filter((t) => t.category === c)
            .map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
        </optgroup>
      ))}
    </Select>
  );
}
