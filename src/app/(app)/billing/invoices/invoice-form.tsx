"use client";
import { useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Checkbox, Input, Label, Select, Textarea } from "@/components/ui/input";
import { Field, Form, SubmitButton, useSubmit } from "@/components/form";
import { TeethPicker } from "@/components/teeth-picker";
import { TreatmentSelect } from "@/components/treatment-select";
import { Badge } from "@/components/ui/badge";
import { createInvoiceAction, updateInvoiceAction } from "@/server/actions/billing";
import type { InvoiceEditFormInput } from "@/server/services/billing";
import type { TreatmentOption } from "@/server/services/treatments";
import { formatDate } from "@/lib/dates";
import { calculateInvoice, formatMoney, money, type DiscountInput } from "@/lib/money";
import { paymentMethodLabels } from "@/lib/labels";
import type { PaymentMethod } from "@/lib/billing";
import { formatTeeth, type Dentition, type ToothNotation } from "@/lib/teeth";
import { cn } from "@/lib/utils";
import { lineFromRecord, type DiscountKindValue, type InvoiceLineValue, type RecordOption } from "./lines";

type Line = InvoiceLineValue & { key: number; priceTouched: boolean; descriptionTouched: boolean };

export type InvoiceFormValues = {
  dentistId: string;
  issueDate: string;
  dueDate: string;
  notes: string;
  items: InvoiceLineValue[];
  invoiceDiscountKind: DiscountKindValue;
  invoiceDiscountValue: string;
  discountReason: string;
  discountAuthorizedById: string;
};

type Props = {
  target: { kind: "create"; patientId: string; visitId: string | null } | { kind: "edit"; invoiceId: string; amountPaid: string };
  initial: InvoiceFormValues;
  records: RecordOption[];
  treatments: TreatmentOption[];
  dentists: { id: string; fullName: string }[];
  today: string;
  notation: ToothNotation;
  defaultDentition: Dentition;
  billing: { canReceive: boolean; methods: PaymentMethod[]; authorizers: { id: string; fullName: string }[]; currency: string };
};

const AMOUNT = /^\d{1,12}(\.\d{1,2})?$/;
const clean = (v: string) => v.replace(/,/g, "").trim();
const isAmount = (v: string) => AMOUNT.test(clean(v));

function discountOf(kind: DiscountKindValue, value: string): DiscountInput {
  if (!kind || !isAmount(value) || money(clean(value)).isZero()) return null;
  return { kind, value: clean(value) };
}

/** Discount type, then the amount once a type is chosen. Choosing "None" clears the amount. */
function DiscountControl({
  id,
  label,
  currency,
  kind,
  value,
  onChange,
}: {
  id: string;
  label: string;
  currency: string;
  kind: DiscountKindValue;
  value: string;
  onChange: (kind: DiscountKindValue, value: string) => void;
}) {
  return (
    <div className={cn("grid gap-2", kind && "grid-cols-[5rem_minmax(0,1fr)]")}>
      <Select
        id={id}
        value={kind}
        onChange={(e) => {
          const next = e.target.value as DiscountKindValue;
          onChange(next, next ? value : "");
        }}
      >
        <option value="">None</option>
        <option value="percent">%</option>
        <option value="fixed">{currency}</option>
      </Select>
      {kind && <Input aria-label={label} inputMode="decimal" value={value} onChange={(e) => onChange(kind, e.target.value)} />}
    </div>
  );
}

// Row keys are for React only: DOM ids use the row's position, which the server and the browser agree on.
let keySeq = 1;
const withKey = (line: InvoiceLineValue): Line => ({ ...line, key: keySeq++, priceTouched: true, descriptionTouched: true });
export function InvoiceForm(props: Props) {
  const { target, records, treatments, billing } = props;
  const currency = billing.currency;
  const byId = useMemo(() => new Map(treatments.map((t) => [t.id, t])), [treatments]);
  const recordById = useMemo(() => new Map(records.map((r) => [r.id, r])), [records]);

  const [lines, setLines] = useState<Line[]>(() => props.initial.items.map(withKey));
  const [dentistId, setDentistId] = useState(props.initial.dentistId);
  const [issueDate, setIssueDate] = useState(props.initial.issueDate);
  const [dueDate, setDueDate] = useState(props.initial.dueDate);
  const [notes, setNotes] = useState(props.initial.notes);
  const [invoiceDiscountKind, setInvoiceDiscountKind] = useState<DiscountKindValue>(props.initial.invoiceDiscountKind);
  const [invoiceDiscountValue, setInvoiceDiscountValue] = useState(props.initial.invoiceDiscountValue);
  const [discountReason, setDiscountReason] = useState(props.initial.discountReason);
  const [authorizerId, setAuthorizerId] = useState(props.initial.discountAuthorizedById);
  const [received, setReceived] = useState("");
  const [method, setMethod] = useState<PaymentMethod>(billing.methods[0] ?? "cash");
  const [reference, setReference] = useState("");

  const form = useSubmit((input: InvoiceEditFormInput) =>
    target.kind === "create" ? createInvoiceAction({ ...input, patientId: target.patientId, visitId: target.visitId, payment: billing.canReceive ? { amount: received, method, reference } : null }) : updateInvoiceAction(target.invoiceId, input),
  );

  const blank = (): Line => ({
    key: keySeq++,
    treatmentId: "",
    treatmentRecordId: "",
    description: "",
    teeth: [],
    quantity: "1",
    unitPrice: "",
    discountKind: "",
    discountValue: "",
    priceTouched: false,
    descriptionTouched: false,
  });

  const update = (key: number, patch: Partial<Line>) =>
    setLines((list) =>
      list.map((l) => {
        if (l.key !== key) return l;
        const next = { ...l, ...patch };
        if (patch.treatmentId !== undefined) {
          const treatment = byId.get(next.treatmentId);
          if (!next.priceTouched) next.unitPrice = treatment?.standardPrice ? money(treatment.standardPrice).toString() : "";
          if (!next.descriptionTouched) next.description = treatment?.name ?? "";
        }
        return next;
      }),
    );

  const toggleRecord = (record: RecordOption, on: boolean) =>
    setLines((list) => (on ? [...list.filter((l) => l.treatmentRecordId || l.description || l.unitPrice), withKey(lineFromRecord(record))] : list.filter((l) => l.treatmentRecordId !== record.id)));

  const calc = useMemo(() => {
    if (!lines.length) return { value: null, error: null };
    try {
      return {
        value: calculateInvoice(
          lines.map((l) => ({ quantity: Number(l.quantity), unitPrice: isAmount(l.unitPrice) ? clean(l.unitPrice) : "0", discount: discountOf(l.discountKind, l.discountValue) })),
          discountOf(invoiceDiscountKind, invoiceDiscountValue),
        ),
        error: null,
      };
    } catch (error) {
      return { value: null, error: (error as Error).message };
    }
  }, [lines, invoiceDiscountKind, invoiceDiscountValue]);

  const hasDiscount = !!calc.value && calc.value.discountTotal.greaterThan(0);
  const alreadyPaid = target.kind === "edit" ? money(target.amountPaid) : money(0);
  const receivedAmount = target.kind === "create" && isAmount(received) ? money(clean(received)) : money(0);
  const balance = calc.value ? calc.value.total.minus(alreadyPaid).minus(receivedAmount) : null;
  const linkedRecords = new Set(lines.map((l) => l.treatmentRecordId).filter(Boolean));

  const submit = () =>
    form.submit({
      dentistId,
      issueDate,
      dueDate,
      notes,
      items: lines.map((l) => ({
        treatmentId: l.treatmentId,
        treatmentRecordId: l.treatmentRecordId,
        description: l.description,
        teeth: l.teeth,
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        discountKind: l.discountKind,
        discountValue: l.discountValue,
      })),
      invoiceDiscountKind,
      invoiceDiscountValue,
      discountReason,
      discountAuthorizedById: authorizerId,
    });

  return (
    <Form
      className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_360px]"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="min-w-0 space-y-6">
        {records.length > 0 && (
          <Card>
            <CardHeader>
              <div>
                <CardTitle>Treatments to bill</CardTitle>
                <CardDescription>Recorded treatments not yet on an invoice. Ticked treatments are added as items at their recorded cost.</CardDescription>
              </div>
            </CardHeader>
            <CardContent className="divide-y divide-border p-0">
              {records.map((r) => (
                <label key={r.id} className="flex cursor-pointer items-center gap-3 px-5 py-3 hover:bg-accent/40">
                  <Checkbox checked={linkedRecords.has(r.id)} onChange={(e) => toggleRecord(r, e.target.checked)} />
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">{r.treatmentName}</span>
                    {r.toothNumbers.length > 0 && (
                      <Badge tone="blue" className="ml-2">
                        {formatTeeth(r.toothNumbers, props.notation)}
                      </Badge>
                    )}
                    <span className="block text-xs text-muted-foreground">
                      {formatDate(r.performedOn)} · {r.dentistName}
                    </span>
                  </span>
                  <span className="text-sm font-medium tabular-nums">{formatMoney(r.cost, currency)}</span>
                </label>
              ))}
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-3">
            <CardTitle>Items</CardTitle>
            <Button variant="outline" size="sm" onClick={() => setLines((list) => [...list, blank()])} disabled={lines.length >= 50}>
              <Plus /> Add item
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            {lines.length === 0 && (
              <p className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-[13px] text-muted-foreground">
                Tick a recorded treatment above or add an item from the catalogue.
              </p>
            )}
            {lines.map((l, index) => {
              const err = (field: string) => form.error(`items.${index}.${field}`);
              const record = l.treatmentRecordId ? recordById.get(l.treatmentRecordId) : undefined;
              const line = calc.value?.lines[index];
              return (
                <div key={l.key} className="space-y-3 rounded-xl border border-border p-4">
                  <div className="flex items-start gap-3">
                    <div className="grid min-w-0 flex-1 gap-3 sm:grid-cols-2">
                      {record ? (
                        <div className="flex flex-col gap-1.5">
                          <Label>Treatment</Label>
                          <p className="flex min-h-9 items-center text-[13px] text-muted-foreground">
                            Recorded {formatDate(record.performedOn)} by {record.dentistName}
                          </p>
                        </div>
                      ) : (
                        <Field label="Treatment" htmlFor={`t-${index}`} error={err("treatmentId")}>
                          <TreatmentSelect id={`t-${index}`} treatments={treatments} value={l.treatmentId} onChange={(id) => update(l.key, { treatmentId: id })} />
                        </Field>
                      )}
                      <Field label="Description" htmlFor={`d-${index}`} required error={err("description")}>
                        <Input id={`d-${index}`} value={l.description} aria-invalid={!!err("description") || undefined} onChange={(e) => update(l.key, { description: e.target.value, descriptionTouched: true })} />
                      </Field>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Remove item"
                      className="mt-6"
                      onClick={() => setLines((list) => list.filter((x) => x.key !== l.key))}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                  {!record && (
                    <Field label="Tooth (optional)" error={err("teeth")}>
                      <TeethPicker value={l.teeth} onChange={(teeth) => update(l.key, { teeth })} chart={{}} notation={props.notation} defaultDentition={props.defaultDentition} />
                    </Field>
                  )}
                  {record && l.teeth.length > 0 && <p className="text-[13px] text-muted-foreground">Tooth {formatTeeth(l.teeth, props.notation)}</p>}
                  <div className="grid gap-3 sm:grid-cols-[72px_minmax(0,1fr)_minmax(0,1.4fr)_110px]">
                    <Field label="Qty" htmlFor={`q-${index}`} error={err("quantity")}>
                      <Input id={`q-${index}`} inputMode="numeric" value={l.quantity} onChange={(e) => update(l.key, { quantity: e.target.value })} />
                    </Field>
                    <Field label={`Price (${currency})`} htmlFor={`p-${index}`} required error={err("unitPrice")}>
                      <Input id={`p-${index}`} inputMode="decimal" value={l.unitPrice} aria-invalid={!!err("unitPrice") || undefined} onChange={(e) => update(l.key, { unitPrice: e.target.value, priceTouched: true })} />
                    </Field>
                    <Field label="Discount" htmlFor={`dk-${index}`} error={err("discountValue")}>
                      <DiscountControl
                        id={`dk-${index}`}
                        label="Discount amount"
                        currency={currency}
                        kind={l.discountKind}
                        value={l.discountValue}
                        onChange={(discountKind, discountValue) => update(l.key, { discountKind, discountValue })}
                      />
                    </Field>
                    <div className="flex flex-col gap-1.5">
                      <Label>Line total</Label>
                      <p className="flex h-9 items-center justify-end text-sm font-semibold tabular-nums">{line ? formatMoney(line.net, currency) : "—"}</p>
                    </div>
                  </div>
                </div>
              );
            })}
            {form.error("items") && <p className="text-xs text-danger">{form.error("items")}</p>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Details</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-3">
            <Field label="Dentist" htmlFor="dentist" error={form.error("dentistId")}>
              <Select id="dentist" value={dentistId} onChange={(e) => setDentistId(e.target.value)}>
                <option value="">Not specified</option>
                {props.dentists.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.fullName}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Invoice date" htmlFor="issueDate" required error={form.error("issueDate")}>
              <Input id="issueDate" type="date" max={props.today} value={issueDate} onChange={(e) => setIssueDate(e.target.value)} />
            </Field>
            <Field label="Due date" htmlFor="dueDate" error={form.error("dueDate")} hint="Leave empty if due on receipt.">
              <Input id="dueDate" type="date" min={issueDate} value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </Field>
            <Field label="Notes on the invoice" htmlFor="notes" className="sm:col-span-3" error={form.error("notes")}>
              <Textarea id="notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Printed on the invoice" />
            </Field>
          </CardContent>
        </Card>
      </div>

      <div className="space-y-4 xl:sticky xl:top-20">
        <Card>
          <CardHeader>
            <CardTitle>Summary</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <dl className="space-y-1.5 text-[13px]">
              <Row label="Subtotal" value={calc.value ? formatMoney(calc.value.subtotal, currency) : "—"} />
              {calc.value && calc.value.itemDiscountTotal.greaterThan(0) && <Row label="Item discounts" value={`− ${formatMoney(calc.value.itemDiscountTotal, currency)}`} />}
            </dl>
            <Field label="Invoice discount" htmlFor="inv-dk" error={form.error("invoiceDiscountValue")}>
              <DiscountControl
                id="inv-dk"
                label="Invoice discount amount"
                currency={currency}
                kind={invoiceDiscountKind}
                value={invoiceDiscountValue}
                onChange={(kind, value) => {
                  setInvoiceDiscountKind(kind);
                  setInvoiceDiscountValue(value);
                }}
              />
            </Field>
            {calc.value && calc.value.invoiceDiscountAmount.greaterThan(0) && (
              <dl>
                <Row label="Invoice discount" value={`− ${formatMoney(calc.value.invoiceDiscountAmount, currency)}`} />
              </dl>
            )}
            {hasDiscount && (
              <div className="space-y-3 rounded-lg border border-amber-200 bg-amber-50/60 p-3 dark:border-amber-500/25 dark:bg-amber-500/10">
                <Field label="Discount reason" htmlFor="d-reason" required error={form.error("discountReason")}>
                  <Input id="d-reason" value={discountReason} onChange={(e) => setDiscountReason(e.target.value)} placeholder="e.g. Staff family, follow-up courtesy" />
                </Field>
                <Field label="Authorised by" htmlFor="d-auth" required error={form.error("discountAuthorizedById")}>
                  <Select id="d-auth" value={authorizerId} onChange={(e) => setAuthorizerId(e.target.value)}>
                    <option value="">Select…</option>
                    {billing.authorizers.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.fullName}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
            )}
            <div className="flex items-baseline justify-between border-t border-border pt-3">
              <span className="text-[13px] font-medium">Total</span>
              <span className="text-lg font-semibold tabular-nums">{calc.value ? formatMoney(calc.value.total, currency) : "—"}</span>
            </div>
            {calc.error && <p className="text-xs text-danger">{calc.error}</p>}

            {target.kind === "edit" && (
              <dl className="space-y-1.5 border-t border-border pt-3">
                <Row label="Already paid" value={formatMoney(alreadyPaid, currency)} />
                <Row label="Balance after correction" value={balance ? formatMoney(balance, currency) : "—"} strong tone={balance && balance.isNegative() ? "red" : undefined} />
                {balance && balance.isNegative() && <p className="text-xs text-danger">The corrected total is less than what has been paid. Void a payment first.</p>}
              </dl>
            )}

            {target.kind === "create" && billing.canReceive && (
              <div className="space-y-3 border-t border-border pt-3">
                <Field label="Received now" htmlFor="received" error={form.error("payment.amount")}>
                  <div className="flex gap-2">
                    <Input id="received" inputMode="decimal" value={received} onChange={(e) => setReceived(e.target.value)} placeholder="0" />
                    <Button variant="outline" onClick={() => calc.value && setReceived(calc.value.total.toString())} disabled={!calc.value}>
                      Full
                    </Button>
                  </div>
                </Field>
                {receivedAmount.greaterThan(0) && (
                  <div className="grid grid-cols-2 gap-2">
                    <Field label="Method" htmlFor="method">
                      <Select id="method" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
                        {billing.methods.map((m) => (
                          <option key={m} value={m}>
                            {paymentMethodLabels[m]}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Reference" htmlFor="reference" error={form.error("payment.reference")}>
                      <Input id="reference" value={reference} onChange={(e) => setReference(e.target.value)} placeholder={method === "cash" ? "Optional" : "Transaction ID"} />
                    </Field>
                  </div>
                )}
                <Row label="Balance due" value={balance ? formatMoney(balance, currency) : "—"} strong tone={balance && balance.greaterThan(0) ? "red" : undefined} />
              </div>
            )}

            {form.formError && (
              <p className="text-xs text-danger" role="alert">
                {form.formError}
              </p>
            )}
            <SubmitButton pending={form.pending} variant="brand" size="lg" className="w-full" disabled={!lines.length}>
              {target.kind === "create" ? (receivedAmount.greaterThan(0) ? "Create invoice & receipt" : "Create invoice") : "Save correction"}
            </SubmitButton>
          </CardContent>
        </Card>
      </div>
    </Form>
  );
}

function Row({ label, value, strong, tone }: { label: string; value: string; strong?: boolean; tone?: "red" }) {
  return (
    <div className="flex items-baseline justify-between text-[13px]">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={cn("tabular-nums", strong && "font-semibold", tone === "red" && "text-danger")}>{value}</dd>
    </div>
  );
}
