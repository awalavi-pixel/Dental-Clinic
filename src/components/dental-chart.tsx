"use client";
import { toothConditionMeta } from "@/lib/labels";
import { ARCHES, formatSurfaces, isPatientRight, isUpper, SURFACE_CONDITIONS, toothLabel, toothName, type Dentition, type ToothNotation } from "@/lib/teeth";
import { cn } from "@/lib/utils";

export type ToothState = { condition: string; surfaces: string[] };

/*
 * Each tooth is drawn as a classic circular odontogram: four outer sectors and a centre, one per
 * surface. Upper teeth show the buccal surface at the top, lower teeth at the bottom; the mesial
 * surface always faces the midline.
 */
const SECTORS = {
  top: "M7.98 7.98A17 17 0 0 1 32.02 7.98L24.95 15.05A7 7 0 0 0 15.05 15.05Z",
  right: "M32.02 7.98A17 17 0 0 1 32.02 32.02L24.95 24.95A7 7 0 0 0 24.95 15.05Z",
  bottom: "M32.02 32.02A17 17 0 0 1 7.98 32.02L15.05 24.95A7 7 0 0 0 24.95 24.95Z",
  left: "M7.98 32.02A17 17 0 0 1 7.98 7.98L15.05 15.05A7 7 0 0 0 15.05 24.95Z",
};

function surfaceAt(tooth: string, position: keyof typeof SECTORS): string {
  if (position === "top") return isUpper(tooth) ? "B" : "L";
  if (position === "bottom") return isUpper(tooth) ? "L" : "B";
  const towardsMidline = isPatientRight(tooth) ? "right" : "left";
  return position === towardsMidline ? "M" : "D";
}

export function ToothGlyph({ tooth, state, isPlanned, className }: { tooth: string; state?: ToothState; /** Treatment is planned: a dashed ring. */ isPlanned?: boolean; className?: string }) {
  const condition = state?.condition;
  const color = condition && condition !== "healthy" ? toothConditionMeta[condition]?.color : undefined;
  const absent = condition === "missing" || condition === "extracted";
  const bySurface = !!condition && SURFACE_CONDITIONS.includes(condition) && state!.surfaces.length > 0;
  const fillFor = (surface: string) => {
    if (!color || absent) return undefined;
    if (bySurface) return state!.surfaces.includes(surface) ? color : undefined;
    return color;
  };
  const regionClass = (fill: string | undefined) => cn("stroke-muted-foreground/45", fill ? "" : "fill-card");
  return (
    <svg viewBox="0 0 40 40" className={cn("size-9", absent && "opacity-60", className)} aria-hidden>
      {(Object.keys(SECTORS) as (keyof typeof SECTORS)[]).map((position) => {
        const fill = fillFor(surfaceAt(tooth, position));
        return <path key={position} d={SECTORS[position]} className={regionClass(fill)} style={fill ? { fill } : undefined} strokeWidth={1.2} />;
      })}
      {(() => {
        const fill = fillFor("O");
        return <circle cx={20} cy={20} r={7} className={regionClass(fill)} style={fill ? { fill } : undefined} strokeWidth={1.2} />;
      })()}
      {condition === "crown" && <circle cx={20} cy={20} r={18.6} fill="none" stroke={color} strokeWidth={2.2} />}
      {absent && (
        <path d="M9 9 31 31M31 9 9 31" stroke={color} strokeWidth={2.6} strokeLinecap="round" />
      )}
      {isPlanned && <circle cx={20} cy={20} r={18.7} fill="none" className="stroke-brand" strokeWidth={2.2} strokeDasharray="5.2 4.6" />}
    </svg>
  );
}

/** "Lower left first molar (36) — Decayed O, planned: Teeth Filling" */
export function toothTitle(tooth: string, notation: ToothNotation, state?: ToothState, planned: string[] = []): string {
  const facts = [
    state && [toothConditionMeta[state.condition]?.label ?? state.condition, formatSurfaces(state.surfaces)].filter(Boolean).join(" "),
    planned.length > 0 && `planned: ${planned.join(", ")}`,
  ].filter(Boolean);
  return [`${toothName(tooth)} (${toothLabel(tooth, notation)})`, facts.join(", ")].filter(Boolean).join(" — ");
}

/**
 * The upper and lower arches as seen facing the patient (patient's right on the left). With
 * `onSelect` the teeth are buttons; `selected` highlights them, `planned` names what is planned for each.
 */
export function DentalChart({
  chart,
  planned = {},
  dentition,
  notation,
  selected = [],
  onSelect,
  size = "md",
}: {
  chart: Record<string, ToothState>;
  planned?: Record<string, string[]>;
  dentition: Dentition;
  notation: ToothNotation;
  selected?: string[];
  onSelect?: (tooth: string) => void;
  size?: "sm" | "md";
}) {
  const { upper, lower } = ARCHES[dentition];
  const half = upper.length / 2;
  const cell = (tooth: string, labelBelow: boolean) => {
    const state = chart[tooth];
    const isSelected = selected.includes(tooth);
    const label = <span className={cn("text-[11px] font-medium tabular-nums", isSelected ? "text-brand" : "text-muted-foreground")}>{toothLabel(tooth, notation)}</span>;
    const body = (
      <>
        {!labelBelow && label}
        <ToothGlyph tooth={tooth} state={state} isPlanned={tooth in planned} className={cn("aspect-square h-auto w-full", size === "sm" ? "max-w-7" : "max-w-9")} />
        {labelBelow && label}
      </>
    );
    const className = cn("flex min-w-0 flex-1 flex-col items-center gap-1 rounded-lg px-0.5 py-1.5 transition-colors", isSelected && "bg-brand/10 ring-2 ring-brand");
    const title = toothTitle(tooth, notation, state, planned[tooth]);
    return onSelect ? (
      <button key={tooth} type="button" title={title} aria-label={title} aria-pressed={isSelected} onClick={() => onSelect(tooth)} className={cn(className, "cursor-pointer hover:bg-muted")}>
        {body}
      </button>
    ) : (
      <div key={tooth} title={title} className={className}>
        {body}
      </div>
    );
  };
  // Each arch is split at the midline; teeth share the available width and the chart scrolls only on very narrow screens.
  const row = (teeth: string[], labelBelow: boolean) => (
    <div className="flex gap-3">
      <div className="flex flex-1">{teeth.slice(0, half).map((t) => cell(t, labelBelow))}</div>
      <div className="w-px self-stretch bg-border" />
      <div className="flex flex-1">{teeth.slice(half).map((t) => cell(t, labelBelow))}</div>
    </div>
  );
  return (
    <div className="overflow-x-auto p-0.5">
      <div className={cn("mx-auto", size === "sm" ? "min-w-[440px] max-w-[620px]" : "min-w-[520px] max-w-[760px]")}>
        {row(upper, false)}
        <div className="my-1.5 flex items-center gap-3 px-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
          <span>Right</span>
          <div className="h-px flex-1 bg-border" />
          <span>Upper · Lower</span>
          <div className="h-px flex-1 bg-border" />
          <span>Left</span>
        </div>
        {row(lower, true)}
      </div>
    </div>
  );
}

export function ChartLegend({ conditions, hasPlanned }: { conditions: string[]; hasPlanned: boolean }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5">
      {conditions.map((c) => (
        <li key={c} className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <span className="size-2.5 rounded-full" style={{ background: toothConditionMeta[c]?.color }} />
          {toothConditionMeta[c]?.label ?? c}
        </li>
      ))}
      {hasPlanned && (
        <li className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <span className="size-3 rounded-full border-[1.5px] border-dashed border-brand" />
          Treatment planned
        </li>
      )}
    </ul>
  );
}

/** Two-option segmented control used for dentition and notation switches. */
export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-lg border border-border bg-muted/50 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "h-7 rounded-md px-2.5 text-xs font-medium transition-colors",
            value === o.value ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
