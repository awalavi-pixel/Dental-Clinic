"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useState, useTransition } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, LoaderCircle, Search, X } from "lucide-react";
import { Button } from "./ui/button";
import { Input, Select } from "./ui/input";
import { addDays, type DateRange, type DateString } from "@/lib/dates";
import { onNavigation } from "@/lib/navigation";
import type { Granularity, RangePreset } from "@/lib/reports";
import { cn } from "@/lib/utils";

function useUpdateParams() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();
  const update = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(changes)) {
      if (v === null || v === "") next.delete(k);
      else next.set(k, v);
    }
    next.delete("page");
    const qs = next.toString();
    startTransition(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
  };
  return { params, update, pending };
}

/** A search box kept in the URL (as `q` by default). It searches once the person pauses, unless they have chosen another page by then. */
export function SearchParamInput({ name = "q", placeholder, className, autoFocus }: { name?: string; placeholder: string; className?: string; autoFocus?: boolean }) {
  const { params, update, pending } = useUpdateParams();
  const inUrl = params.get(name) ?? "";
  const [value, setValue] = useState(inUrl);
  const [searched, setSearched] = useState(inUrl);
  const [previousInUrl, setPreviousInUrl] = useState(inUrl);
  if (inUrl !== previousInUrl) {
    setPreviousInUrl(inUrl);
    // Not what this box searched for: "Clear filters", or the Back button.
    if (inUrl !== searched) {
      setSearched(inUrl);
      setValue(inUrl);
    }
  }
  const search = (text: string) => {
    setSearched(text);
    update({ [name]: text });
  };

  const text = value.trim();
  useEffect(() => {
    if (text === searched) return;
    const timer = setTimeout(() => search(text), 300);
    const stopListening = onNavigation(() => clearTimeout(timer));
    return () => {
      clearTimeout(timer);
      stopListening();
    };
  });

  return (
    <div className={cn("relative w-full sm:max-w-sm", className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        type="search"
        value={value}
        autoFocus={autoFocus}
        placeholder={placeholder}
        aria-label={placeholder}
        className="pl-9 pr-9 [&::-webkit-search-cancel-button]:hidden"
        onChange={(e) => setValue(e.target.value)}
      />
      {pending ? (
        <LoaderCircle className="absolute right-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />
      ) : value ? (
        <button
          type="button"
          aria-label="Clear search"
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
          onClick={() => {
            setValue("");
            search("");
          }}
        >
          <X className="size-3.5" />
        </button>
      ) : null}
    </div>
  );
}

export function SelectParam({
  name,
  options,
  placeholder,
  className,
}: {
  name: string;
  options: { value: string; label: string }[];
  placeholder: string;
  className?: string;
}) {
  const { params, update } = useUpdateParams();
  return (
    <div className={cn("w-full sm:w-44", className)}>
      <Select aria-label={placeholder} value={params.get(name) ?? ""} onChange={(e) => update({ [name]: e.target.value || null })}>
        <option value="">{placeholder}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </Select>
    </div>
  );
}

/** Browsers report every digit of a typed year ("0002-12-01" on the way to 2026); earlier dates are still being typed. */
const FIRST_FULL_YEAR = "1900";

/** A date box that applies its value once the date is complete. Left empty, it shows the date in use again. */
function DateInput({ value, onCommit, className, ...props }: { value: string; onCommit: (value: string) => void } & Omit<React.ComponentProps<typeof Input>, "value" | "onChange" | "type">) {
  const [draft, setDraft] = useState(value);
  const [applied, setApplied] = useState(value);
  if (value !== applied) {
    setApplied(value);
    setDraft(value);
  }
  return (
    <Input
      type="date"
      className={cn("w-[150px]", className)}
      value={draft}
      onChange={(e) => {
        const next = e.target.value;
        setDraft(next);
        if (next === "" || next >= FIRST_FULL_YEAR) onCommit(next);
      }}
      onBlur={() => draft === "" && setDraft(value)}
      {...props}
    />
  );
}

/** `applied` is the date the list goes by while none is chosen. */
function DateParam({ name, label, applied = "", className }: { name: string; label: string; applied?: string; className?: string }) {
  const { params, update } = useUpdateParams();
  return (
    <label className={cn("flex items-center gap-2 text-[13px] text-muted-foreground", className)}>
      <span className="shrink-0">{label}</span>
      <DateInput value={params.get(name) ?? applied} onCommit={(v) => update({ [name]: v || null })} />
    </label>
  );
}

/** The two dates of a period, which stay next to each other where the screen is wide enough for both. */
export function DateRangeParam({ names = ["from", "to"], label = "From", applied }: { names?: [string, string]; label?: string; applied?: Partial<DateRange> }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <DateParam name={names[0]} label={label} applied={applied?.from} />
      <DateParam name={names[1]} label="to" applied={applied?.to} />
    </div>
  );
}

/** A period for reports, kept in the URL as `from` and `to`: a ready-made one from the list, or any two dates. */
export function RangePicker({ value, presets }: { value: DateRange; presets: RangePreset[] }) {
  const { update } = useUpdateParams();
  const chosen = presets.findIndex((p) => p.from === value.from && p.to === value.to);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="w-full sm:w-44">
        <Select
          aria-label="Period"
          value={chosen === -1 ? "custom" : chosen}
          onChange={(e) => {
            const { from, to } = presets[Number(e.target.value)];
            update({ from, to });
          }}
        >
          {presets.map((p, i) => (
            <option key={p.label} value={i}>
              {p.label}
            </option>
          ))}
          {chosen === -1 && (
            <option value="custom" disabled>
              Custom dates
            </option>
          )}
        </Select>
      </div>
      <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
        <DateInput aria-label="From" value={value.from} onCommit={(from) => from && update({ from, to: value.to })} />
        <span>to</span>
        <DateInput aria-label="To" value={value.to} onCommit={(to) => to && update({ from: value.from, to })} />
      </div>
    </div>
  );
}

const GRANULARITY_LABELS: Record<Granularity, string> = { day: "Daily", week: "Weekly", month: "Monthly", year: "Yearly" };

/** Switches a trend between days, weeks, months and years, kept in the URL as `by`. */
export function GranularityPicker({ value, options }: { value: Granularity; options: Granularity[] }) {
  const { update } = useUpdateParams();
  if (options.length < 2) return null;
  return (
    <div role="group" aria-label="Show figures" className="inline-flex h-9 items-center gap-1 rounded-lg bg-muted p-1">
      {options.map((option) => (
        <button
          key={option}
          type="button"
          aria-pressed={option === value}
          onClick={() => update({ by: option })}
          className={cn(
            "h-7 cursor-pointer rounded-md px-2.5 text-[13px] font-medium text-muted-foreground transition hover:text-foreground",
            option === value && "bg-card text-foreground shadow-sm",
          )}
        >
          {GRANULARITY_LABELS[option]}
        </button>
      ))}
    </div>
  );
}

/** One day, kept in the URL as `date`, with steps to the day before and after; never past `max`. */
export function DayPicker({ value, max }: { value: DateString; max: DateString }) {
  const { update } = useUpdateParams();
  const go = (date: DateString) => update({ date });
  return (
    <div className="flex items-center gap-2">
      <Button variant="outline" size="icon" aria-label="Day before" onClick={() => go(addDays(value, -1))}>
        <ChevronLeft />
      </Button>
      <DateInput aria-label="Day" value={value} max={max} onCommit={(date) => date && go(date)} />
      <Button variant="outline" size="icon" aria-label="Day after" disabled={value >= max} onClick={() => go(addDays(value, 1))}>
        <ChevronRight />
      </Button>
    </div>
  );
}

function ClearFilters({ keys }: { keys: string[] }) {
  const { params, update } = useUpdateParams();
  if (!keys.some((k) => params.get(k))) return null;
  return (
    <button
      type="button"
      onClick={() => update(Object.fromEntries(keys.map((k) => [k, null])))}
      className="inline-flex h-9 items-center gap-1 rounded-lg px-2 text-[13px] text-muted-foreground hover:bg-accent hover:text-foreground"
    >
      <X className="size-3.5" /> Clear filters
    </button>
  );
}

/**
 * The filters of a list and a way to clear them. `keys` are their names in the URL, with that of the search box.
 * On a phone they stay behind a button, so that the list itself is in sight.
 */
export function Filters({ keys, children }: { keys: string[]; children: React.ReactNode }) {
  const { params } = useUpdateParams();
  const id = useId();
  const [open, setOpen] = useState(false);
  const inUse = keys.filter((key) => key !== "q" && params.get(key)).length;
  return (
    <>
      <Button type="button" variant="outline" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className="justify-between sm:hidden">
        Filters{inUse > 0 && ` (${inUse})`}
        <ChevronDown className={cn("transition-transform", open && "rotate-180")} />
      </Button>
      <div id={id} className={cn("flex-wrap items-center gap-2 sm:flex", open ? "flex" : "hidden")}>
        {children}
        <ClearFilters keys={keys} />
      </div>
    </>
  );
}
