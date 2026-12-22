"use client";
import { useContext, useState } from "react";
import { Command } from "cmdk";
import { LoaderCircle, Search, X } from "lucide-react";
import { FieldContext } from "./ui/input";
import { Popover, PopoverAnchor, PopoverContent } from "./ui/popover";
import { useEarlyChange } from "./ui/early-change";
import { Avatar } from "./avatar";
import { useLiveSearch } from "./use-live-search";
import { findPatients } from "@/server/actions/patients";
import { cn } from "@/lib/utils";

export type PickedPatient = { id: string; fullName: string; patientCode: string; phone: string };

export function PatientPicker({
  name,
  value,
  onChange,
  placeholder = "Search by name, patient ID or phone",
  autoFocus,
  disabled,
}: {
  name?: string;
  value: PickedPatient | null;
  onChange: (patient: PickedPatient | null) => void;
  placeholder?: string;
  autoFocus?: boolean;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const field = useContext(FieldContext);
  const earlyChange = useEarlyChange();
  const choose = ({ id, fullName, patientCode, phone }: PickedPatient) => {
    onChange({ id, fullName, patientCode, phone });
    type("");
    setOpen(false);
  };
  const { query, type, results, pending, isLongEnough, foundNothing, list, input } = useLiveSearch<PickedPatient>({
    search: findPatients,
    keyOf: (patient) => patient.id,
    isExact: (patient, q) => patient.patientCode.toLowerCase() === q.toLowerCase(),
    onChoose: choose,
  });

  if (value) {
    return (
      <div className={cn("flex h-11 items-center gap-3 rounded-lg border border-input bg-card px-2.5", disabled && "opacity-60")}>
        {name && <input type="hidden" name={name} value={value.id} />}
        <Avatar name={value.fullName} size="sm" />
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate text-sm font-medium">{value.fullName}</p>
          <p className="truncate text-xs text-muted-foreground">
            {value.patientCode} · {value.phone}
          </p>
        </div>
        {!disabled && (
          <button
            type="button"
            onClick={() => onChange(null)}
            className="rounded-md p-1.5 text-muted-foreground transition hover:bg-accent hover:text-foreground"
            aria-label="Change patient"
          >
            <X className="size-4" />
          </button>
        )}
      </div>
    );
  }

  return (
    <Popover open={open && isLongEnough} onOpenChange={setOpen}>
      <Command className="relative" {...list}>
        <PopoverAnchor asChild>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Command.Input
              ref={earlyChange}
              {...input}
              onValueChange={(text) => {
                input.onValueChange(text);
                setOpen(true);
              }}
              autoFocus={autoFocus}
              disabled={disabled}
              placeholder={placeholder}
              {...field}
              onFocus={() => isLongEnough && setOpen(true)}
              className="h-11 w-full rounded-lg border border-input bg-card pl-9 pr-9 text-sm shadow-xs outline-none transition placeholder:text-muted-foreground/70 focus:border-brand focus:ring-3 focus:ring-brand/20 aria-invalid:border-danger"
            />
            {pending && <LoaderCircle className="absolute right-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />}
          </div>
        </PopoverAnchor>
        <PopoverContent
          align="start"
          className="w-[var(--radix-popover-trigger-width)] min-w-72 p-1"
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          <Command.List className="max-h-72 overflow-y-auto">
            {foundNothing && (
              <div className="px-3 py-6 text-center text-[13px] text-muted-foreground">No patients match “{query.trim()}”.</div>
            )}
            {results.map((p) => (
              <Command.Item
                key={p.id}
                value={p.id}
                onSelect={() => choose(p)}
                className="flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 aria-selected:bg-accent"
              >
                <Avatar name={p.fullName} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{p.fullName}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {p.patientCode} · {p.phone}
                  </span>
                </span>
              </Command.Item>
            ))}
          </Command.List>
        </PopoverContent>
      </Command>
    </Popover>
  );
}
