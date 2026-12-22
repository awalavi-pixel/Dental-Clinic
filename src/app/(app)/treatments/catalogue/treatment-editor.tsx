"use client";
import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox, Input, Select, Textarea } from "@/components/ui/input";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, Form, SubmitButton, useAction, useActionForm } from "@/components/form";
import { deleteTreatmentAction, saveTreatmentAction } from "@/server/actions/clinical";
import type { CatalogueEntry } from "@/server/services/treatments";
import { toothConditionMeta, treatmentCategoryLabels } from "@/lib/labels";
import { money } from "@/lib/money";
import { TOOTH_CONDITIONS } from "@/lib/teeth";

type EditorProps = { treatment?: CatalogueEntry; currency: string; dentists: { id: string; fullName: string }[] };

export function TreatmentEditor(props: EditorProps) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {props.treatment ? (
          <Button variant="ghost" size="icon-sm" aria-label={`Edit ${props.treatment.name}`}>
            <Pencil />
          </Button>
        ) : (
          <Button variant="brand">
            <Plus /> Add treatment
          </Button>
        )}
      </DialogTrigger>
      <DialogContent size="lg">
        <TreatmentForm {...props} onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

// Rendered inside DialogContent, which unmounts on close: each opening starts from the saved values, without old errors.
function TreatmentForm({ treatment, currency, dentists, onDone }: EditorProps & { onDone: () => void }) {
  const form = useActionForm(saveTreatmentAction.bind(null, treatment?.id ?? null), { onSuccess: onDone });
  return (
    <Form onSubmit={form.onSubmit} className="flex min-h-0 flex-1 flex-col">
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
        <Field label="Dentist" htmlFor="tr-dentist" error={form.error("defaultDentistId")} hint="Filled in when the treatment is booked.">
          <Select id="tr-dentist" name="defaultDentistId" defaultValue={treatment?.defaultDentistId ?? ""}>
            <option value="">Any dentist</option>
            {dentists.map((d) => (
              <option key={d.id} value={d.id}>
                {d.fullName}
              </option>
            ))}
          </Select>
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
        <Button variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <SubmitButton pending={form.pending} variant="brand">
          {treatment ? "Save changes" : "Add treatment"}
        </SubmitButton>
      </DialogFooter>
    </Form>
  );
}

export function DeleteTreatmentButton({ id, name }: { id: string; name: string }) {
  const remove = useAction(deleteTreatmentAction);
  return (
    <ConfirmDialog
      title={`Delete "${name}"`}
      description="Only treatments that no booking, plan or invoice refers to can be deleted. To stop offering one that has been used, edit it instead."
      confirmLabel="Delete treatment"
      destructive
      onConfirm={() => remove.execute(id)}
    >
      <Button variant="ghost" size="icon-sm" aria-label={`Delete ${name}`} disabled={remove.pending}>
        <Trash2 />
      </Button>
    </ConfirmDialog>
  );
}
