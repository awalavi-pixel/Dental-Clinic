"use client";
import { useState } from "react";
import { Alert } from "@/components/alert";
import { Field, FormSection, useActionForm } from "@/components/form";
import { Input, Select } from "@/components/ui/input";
import { PAYMENT_METHODS, type PaymentMethod } from "@/lib/billing";
import { paymentMethodLabels } from "@/lib/labels";
import { CURRENCIES, CURRENCY_CODES, formatCode, NUMBER_PADDINGS, NUMBERED_RECORDS, type NumberedRecord } from "@/lib/settings";
import { updateBillingAction } from "@/server/actions/settings";
import { CheckGroup, SettingsForm } from "../settings-form";

type NumberingField = (typeof NUMBERED_RECORDS)[number]["prefix" | "padding"];
type Defaults = { currency: string; enabledPaymentMethods: PaymentMethod[] } & Record<Extract<NumberingField, `${string}Prefix`>, string> & Record<Extract<NumberingField, `${string}Padding`>, number>;

export function BillingForm({ defaults, next }: { defaults: Defaults; next: Record<NumberedRecord, number> }) {
  const form = useActionForm(updateBillingAction);
  const [currency, setCurrency] = useState(defaults.currency);
  return (
    <SettingsForm form={form}>
      <FormSection title="Currency">
        <Field label="Currency" htmlFor="currency" required error={form.error("currency")}>
          <Select id="currency" name="currency" value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {CURRENCY_CODES.map((code) => (
              <option key={code} value={code}>
                {code} · {CURRENCIES[code]}
              </option>
            ))}
          </Select>
        </Field>
        {currency !== defaults.currency && (
          <Alert variant="warning" title="Amounts are not converted" className="sm:col-span-2">
            Everything already recorded keeps its number and is shown in {currency} from now on: {defaults.currency} 1,000 becomes {currency} 1,000, also on past invoices.
          </Alert>
        )}
      </FormSection>
      <FormSection title="Payment methods" description="What staff can choose when they record a payment. Payments already recorded keep theirs.">
        <CheckGroup
          name="enabledPaymentMethods"
          label="Accepted"
          options={PAYMENT_METHODS.map((m) => ({ value: m, label: paymentMethodLabels[m] }))}
          defaultValue={defaults.enabledPaymentMethods}
          error={form.error("enabledPaymentMethods")}
          className="sm:col-span-2"
        />
      </FormSection>
      <FormSection title="Numbering" description="Every record gets the next number by itself. A new prefix applies from the next one; numbers already given never change.">
        <div className="space-y-5 sm:col-span-2">
          {NUMBERED_RECORDS.map((record) => (
            <Numbering
              key={record.key}
              record={record}
              prefix={defaults[record.prefix]}
              padding={defaults[record.padding]}
              next={next[record.key]}
              error={form.error(record.prefix) ?? form.error(record.padding)}
            />
          ))}
        </div>
      </FormSection>
    </SettingsForm>
  );
}

function Numbering({ record, ...initial }: { record: (typeof NUMBERED_RECORDS)[number]; prefix: string; padding: number; next: number; error?: string }) {
  const [prefix, setPrefix] = useState(initial.prefix);
  const [padding, setPadding] = useState(initial.padding);
  return (
    <fieldset>
      <legend className="mb-1.5 text-[13px] font-medium">{record.label}</legend>
      <div className="grid grid-cols-[minmax(0,1fr)_7.5rem] items-center gap-3 sm:grid-cols-[minmax(0,10rem)_7.5rem_1fr]">
        <Input name={record.prefix} aria-label={`${record.label}: prefix`} aria-invalid={!!initial.error || undefined} value={prefix} onChange={(e) => setPrefix(e.target.value)} className="font-mono" autoComplete="off" />
        <Select name={record.padding} aria-label={`${record.label}: digits`} value={padding} onChange={(e) => setPadding(Number(e.target.value))}>
          {NUMBER_PADDINGS.map((n) => (
            <option key={n} value={n}>
              {n} digits
            </option>
          ))}
        </Select>
        <p className="col-span-2 text-xs text-muted-foreground sm:col-span-1">
          Next: <span className="font-mono text-foreground">{formatCode(prefix.trim(), initial.next, padding)}</span>
        </p>
      </div>
      {initial.error && (
        <p className="mt-1.5 text-xs text-danger" role="alert">
          {initial.error}
        </p>
      )}
    </fieldset>
  );
}
