"use client";
import { useState } from "react";
import { Plus, X } from "lucide-react";
import { sortTeeth, toothLabel, toothName, type Dentition, type ToothNotation } from "@/lib/teeth";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "./ui/dialog";
import { DentalChart, Segmented, type ToothState } from "./dental-chart";

/** Selected teeth as removable chips, with a chart dialog to pick them. */
export function TeethPicker({
  value,
  onChange,
  chart,
  notation,
  defaultDentition,
  invalid,
}: {
  value: string[];
  onChange: (teeth: string[]) => void;
  /** The patient's present chart; left out for those who may not see it. */
  chart?: Record<string, ToothState>;
  notation: ToothNotation;
  defaultDentition: Dentition;
  invalid?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string[]>(value);
  const [dentition, setDentition] = useState<Dentition>(defaultDentition);
  const toggle = (tooth: string) => setDraft((d) => (d.includes(tooth) ? d.filter((t) => t !== tooth) : [...d, tooth]));

  return (
    <div className={cn("flex min-h-9 flex-wrap items-center gap-1.5 rounded-lg", invalid && "ring-2 ring-danger/30")}>
      {sortTeeth(value).map((tooth) => (
        <span key={tooth} title={toothName(tooth)} className="inline-flex h-7 items-center gap-1 rounded-md bg-brand/10 pl-2 pr-1 text-xs font-semibold tabular-nums text-brand">
          {toothLabel(tooth, notation)}
          <button type="button" aria-label={`Remove tooth ${toothLabel(tooth, notation)}`} onClick={() => onChange(value.filter((t) => t !== tooth))} className="rounded p-0.5 hover:bg-brand/15">
            <X className="size-3" />
          </button>
        </span>
      ))}
      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (next) setDraft(value);
        }}
      >
        <DialogTrigger asChild>
          <Button variant="outline" size="xs">
            <Plus /> {value.length ? "Change teeth" : "Select teeth"}
          </Button>
        </DialogTrigger>
        <DialogContent size="xl">
          <DialogHeader>
            <DialogTitle>Select teeth</DialogTitle>
            <DialogDescription>Click teeth to select or deselect them.{chart && " Colours show the current chart."}</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <Segmented
              label="Dentition"
              value={dentition}
              onChange={setDentition}
              options={[
                { value: "permanent", label: "Adult (permanent)" },
                { value: "primary", label: "Child (primary)" },
              ]}
            />
            <DentalChart chart={chart ?? {}} dentition={dentition} notation={notation} selected={draft} onSelect={toggle} />
          </DialogBody>
          <DialogFooter className="justify-between">
            <p className="text-[13px] text-muted-foreground">
              {draft.length ? `Selected: ${sortTeeth(draft).map((t) => toothLabel(t, notation)).join(", ")}` : "No tooth selected"}
            </p>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setDraft([])} disabled={!draft.length}>
                Clear
              </Button>
              <Button
                variant="brand"
                onClick={() => {
                  onChange(sortTeeth(draft));
                  setOpen(false);
                }}
              >
                Done
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
