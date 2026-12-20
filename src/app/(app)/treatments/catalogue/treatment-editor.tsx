"use client";
import { useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox, Input, Select, Textarea } from "@/components/ui/input";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, SubmitButton, useActionForm } from "@/components/form";
import { saveTreatmentAction } from "@/server/actions/clinical";
import type { CatalogueEntry } from "@/server/services/treatments";
import { toothConditionMeta, treatmentCategoryLabels } from "@/lib/labels";
import { money } from "@/lib/money";
import { TOOTH_CONDITIONS } from "@/lib/teeth";

export function TreatmentEditor({ treatment, currency }: { treatment?: CatalogueEntry; currency: string }) {
  const [open, setOpen] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const form = useActionForm(saveTreatmentAction.bind(null, treatment?.id ?? null), { onSuccess: () => setOpen(false) });
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setFormKey((k) => k + 1);
      }}
    >
      <DialogTrigger asChild>
        {treatment ? (
          <Button variant="ghost" size="icon-sm" aria-label={`Edit ${treatment.name}`}>
            <Pencil />
          </Button>
        ) : (
          <Button variant="brand">
            <Plus /> Add treatment
          </Button>
        )}
      </DialogTrigger>
      <DialogContent size="lg">
        <form key={formKey} onSubmit={form.onSubmit} className="flex min-h-0 flex-1 flex-col">
          <DialogHeader>
            <DialogTitle>{treatment ? `Edit ${treatment.name}` : "Add treatment"}</DialogTitle>
            <DialogDescription>Prices apply to new treatment and invoices; past invoices keep the price they were issued with.</DialogDescription>
          </DialogHeader>
          <DialogBody className="grid gap-4 sm:grid-cols-2">
            <Field label="Name" htmlFor="tr-name" required error={form.error("name")} className="sm:col-span-2">
              <Input id="tr-name" name="name" defaultValue={treatment?.name} autoFocus />
            </Field>
            <Field label="Category" htmlFor="tr-category" required error={form.error("category")}>
              <Select id="tr-category" name="category" defaultValue={treatment?.category ?? "general"}>
                {Object.entries(treatmentCategoryLabels).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={`Standard price (${currency})`} htmlFor="tr-price" error={form.error("standardPrice")} hint="Leave blank to enter the price each time.">
              <Input id="tr-price" name="standardPrice" inputMode="decimal" defaultValue={treatment?.standardPrice ? money(treatment.standardPrice).toString() : ""} />
            </Field>
            <Field label="Usual duration (minutes)" htmlFor="tr-duration" error={form.error("durationMinutes")} hint="Used as the default appointment length.">
              <Input id="tr-duration" name="durationMinutes" inputMode="numeric" defaultValue={treatment?.durationMinutes ?? ""} />
            </Field>
            <Field label="Dental chart when completed" htmlFor="tr-chart" error={form.error("chartCondition")}>
              <Select id="tr-chart" name="chartCondition" defaultValue={treatment?.chartCondition ?? ""}>
                <option value="">No chart change</option>
                {TOOTH_CONDITIONS.filter((c) => c !== "healthy").map((c) => (
                  <option key={c} value={c}>
                    Mark tooth as {toothConditionMeta[c].label.toLowerCase()}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Description" htmlFor="tr-description" error={form.error("description")} className="sm:col-span-2">
              <Textarea id="tr-description" name="description" rows={2} defaultValue={treatment?.description ?? ""} />
            </Field>
            <Field label="Sort order" htmlFor="tr-sort" error={form.error("sortOrder")} hint="Lower numbers appear first in lists.">
              <Input id="tr-sort" name="sortOrder" inputMode="numeric" defaultValue={treatment?.sortOrder ?? 0} />
            </Field>
            <div className="flex flex-col justify-center gap-2.5 text-[13px]">
              <label className="flex cursor-pointer items-center gap-2">
                <Checkbox name="requiresTooth" defaultChecked={treatment?.requiresTooth ?? false} /> A tooth must be selected
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <Checkbox name="isActive" defaultChecked={treatment?.isActive ?? true} /> Offered (shown in lists)
              </label>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <SubmitButton pending={form.pending} variant="brand">
              {treatment ? "Save changes" : "Add treatment"}
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
