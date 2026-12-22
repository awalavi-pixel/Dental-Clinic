"use client";
import { Field, FormSection, useActionForm } from "@/components/form";
import { Input, Select, Textarea } from "@/components/ui/input";
import { TOOTH_NOTATIONS, toothNotationLabels, type ToothNotation } from "@/lib/teeth";
import { updateDocumentsAction } from "@/server/actions/settings";
import { SettingsForm } from "../settings-form";

type Defaults = { invoiceTerms: string | null; invoiceFooter: string | null; prescriptionFooter: string | null; toothNumbering: ToothNotation };

export function DocumentsForm({ defaults, automaticFooter }: { defaults: Defaults; automaticFooter: string }) {
  const form = useActionForm(updateDocumentsAction);
  return (
    <SettingsForm form={form}>
      <FormSection title="Invoices" description="Changes also show on invoices printed again later.">
        <Field label="Payment terms" htmlFor="invoiceTerms" error={form.error("invoiceTerms")} hint="Under the totals, e.g. how to pay and until when." className="sm:col-span-2">
          <Textarea id="invoiceTerms" name="invoiceTerms" rows={4} defaultValue={defaults.invoiceTerms ?? ""} />
        </Field>
        <Field label="Footer" htmlFor="invoiceFooter" error={form.error("invoiceFooter")} hint="At the bottom of every page of invoices and receipts." className="sm:col-span-2">
          <Input id="invoiceFooter" name="invoiceFooter" placeholder={automaticFooter} defaultValue={defaults.invoiceFooter ?? ""} />
        </Field>
      </FormSection>
      <FormSection title="Prescriptions">
        <Field label="Footer" htmlFor="prescriptionFooter" error={form.error("prescriptionFooter")} hint="At the bottom of every page." className="sm:col-span-2">
          <Input id="prescriptionFooter" name="prescriptionFooter" placeholder={automaticFooter} defaultValue={defaults.prescriptionFooter ?? ""} />
        </Field>
      </FormSection>
      <FormSection title="Tooth numbers" description="How teeth are numbered in the dental chart, treatment records and on documents.">
        <Field label="System" htmlFor="toothNumbering" required error={form.error("toothNumbering")}>
          <Select id="toothNumbering" name="toothNumbering" defaultValue={defaults.toothNumbering}>
            {TOOTH_NOTATIONS.map((n) => (
              <option key={n} value={n}>
                {toothNotationLabels[n]}
              </option>
            ))}
          </Select>
        </Field>
      </FormSection>
    </SettingsForm>
  );
}
