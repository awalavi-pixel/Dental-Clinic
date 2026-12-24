"use client";
import Link from "@/components/link";
import { useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Field, Form, SubmitButton, useSubmit } from "@/components/form";
import { Table, TBody, TD, TH, THead, TR } from "@/components/table";
import { collectPaymentAction } from "@/server/actions/billing";
import type { OpenInvoice } from "@/server/services/billing-reads";
import type { PaymentMethod } from "@/lib/billing";
import { formatDate } from "@/lib/dates";
import { formatMoney, money, sum } from "@/lib/money";
import { paymentMethodLabels } from "@/lib/labels";
import { pluralize } from "@/lib/utils";

type Props = {
  patientId: string;
  invoices: OpenInvoice[];
  initialInvoiceId: string | null;
  methods: PaymentMethod[];
  currency: string;
  today: string;
  nowTime: string;
};

const AMOUNT = /^\d{1,12}(\.\d{1,2})?$/;
const clean = (v: string) => v.replace(/,/g, "").trim();
const isAmount = (v: string) => AMOUNT.test(clean(v));

/** Applies an amount to the invoices in the given order, never more than each balance. */
function allocate(invoices: OpenInvoice[], total: string): Record<string, string> {
  let remaining = isAmount(total) ? money(clean(total)) : money(0);
  const out: Record<string, string> = {};
  for (const invoice of invoices) {
    const take = remaining.greaterThan(invoice.balance) ? money(invoice.balance) : remaining;
    out[invoice.id] = take.greaterThan(0) ? take.toString() : "";
    remaining = remaining.minus(take);
  }
  return out;
}

export function PaymentForm({ patientId, invoices, initialInvoiceId, methods, currency, today, nowTime }: Props) {
  const outstanding = sum(invoices.map((i) => i.balance));
  // The invoice the payment was started from is paid first, then the others oldest first.
  const chosen = invoices.find((i) => i.id === initialInvoiceId);
  const order = chosen ? [chosen, ...invoices.filter((i) => i !== chosen)] : invoices;
  const initialTotal = chosen ? money(chosen.balance).toString() : invoices.length === 1 ? money(invoices[0].balance).toString() : "";
  const [total, setTotal] = useState(initialTotal);
  const [amounts, setAmounts] = useState<Record<string, string>>(() => allocate(order, initialTotal));
  const [method, setMethod] = useState<PaymentMethod>(methods[0] ?? "cash");
  const [reference, setReference] = useState("");
  const [paidOn, setPaidOn] = useState(today);
  const [paidTime, setPaidTime] = useState(nowTime);
  const [notes, setNotes] = useState("");
  const form = useSubmit(collectPaymentAction);

  const applied = sum(Object.values(amounts).filter(isAmount).map(clean));
  const totalAmount = isAmount(total) ? money(clean(total)) : money(0);
  const excess = totalAmount.minus(outstanding);
  const receipts = Object.values(amounts).filter((v) => isAmount(v) && money(clean(v)).greaterThan(0)).length;

  const changeTotal = (value: string) => {
    setTotal(value);
    setAmounts(allocate(order, value));
  };
  const changeAmount = (id: string, value: string) => {
    const next = { ...amounts, [id]: value };
    setAmounts(next);
    setTotal(sum(Object.values(next).filter(isAmount).map(clean)).toString());
  };

  return (
    <Form
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        form.submit({
          patientId,
          allocations: invoices.map((i) => ({ invoiceId: i.id, amount: amounts[i.id] ?? "" })),
          method,
          reference,
          paidOn,
          paidTime,
          notes,
        });
      }}
    >
      <Card>
        <CardHeader>
          <CardTitle>Amount received</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Input aria-label={`Amount received (${currency})`} inputMode="decimal" value={total} onChange={(e) => changeTotal(e.target.value)} placeholder="0" className="h-11 max-w-56 text-lg font-semibold" autoFocus />
            <Button variant="outline" onClick={() => changeTotal(outstanding.toString())}>
              Everything due ({formatMoney(outstanding, currency)})
            </Button>
          </div>
          {excess.greaterThan(0) && (
            <p className="text-xs text-danger">
              {formatMoney(excess, currency)} more than the patient owes. Payments can only be recorded against invoices; create an invoice first for advance payments.
            </p>
          )}
        </CardContent>
      </Card>

      <Card className="overflow-hidden">
        <CardHeader>
          <div>
            <CardTitle>Apply to invoices</CardTitle>
            <CardDescription>
              Applied to {chosen ? `${chosen.invoiceNumber} first, then the oldest invoices` : "the oldest invoices first"}. Adjust the amounts if the patient is paying for a particular invoice.
            </CardDescription>
          </div>
        </CardHeader>
        <Table>
          <THead>
            <TR>
              <TH>Invoice</TH>
              <TH>Date</TH>
              <TH className="text-right">Total</TH>
              <TH className="text-right">Paid</TH>
              <TH className="text-right">Balance</TH>
              <TH className="w-40 text-right">Pay now</TH>
            </TR>
          </THead>
          <TBody>
            {invoices.map((invoice, index) => {
              const error = form.error(`allocations.${index}.amount`);
              return (
                <TR key={invoice.id}>
                  <TD>
                    <Link href={`/billing/invoices/${invoice.id}`} className="font-mono text-[13px] font-medium text-brand hover:underline" target="_blank">
                      {invoice.invoiceNumber}
                    </Link>
                  </TD>
                  <TD className="whitespace-nowrap text-muted-foreground">
                    {formatDate(invoice.issueDate)}
                    {invoice.dueDate && invoice.dueDate < today && <span className="block text-xs text-danger">Overdue since {formatDate(invoice.dueDate)}</span>}
                  </TD>
                  <TD className="whitespace-nowrap text-right tabular-nums">{formatMoney(invoice.total, currency)}</TD>
                  <TD className="whitespace-nowrap text-right tabular-nums text-muted-foreground">{formatMoney(invoice.amountPaid, currency)}</TD>
                  <TD className="whitespace-nowrap text-right font-medium tabular-nums">{formatMoney(invoice.balance, currency)}</TD>
                  <TD>
                    <Input
                      aria-label={`Amount for ${invoice.invoiceNumber}`}
                      inputMode="decimal"
                      value={amounts[invoice.id] ?? ""}
                      onChange={(e) => changeAmount(invoice.id, e.target.value)}
                      className="text-right tabular-nums"
                      aria-invalid={!!error || undefined}
                    />
                    {error && <p className="mt-1 text-xs text-danger">{error}</p>}
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Payment details</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-4">
          <Field label="Method" htmlFor="method" error={form.error("method")}>
            <Select id="method" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
              {methods.map((m) => (
                <option key={m} value={m}>
                  {paymentMethodLabels[m]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Reference" htmlFor="reference" error={form.error("reference")} hint={method === "cash" ? undefined : "Transaction or slip number"}>
            <Input id="reference" value={reference} onChange={(e) => setReference(e.target.value)} placeholder={method === "cash" ? "Optional" : "e.g. TID 1234567"} />
          </Field>
          <Field label="Date received" htmlFor="paidOn" required error={form.error("paidOn")}>
            <Input id="paidOn" type="date" max={today} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
          </Field>
          <Field label="Time" htmlFor="paidTime" required error={form.error("paidTime")}>
            <Input id="paidTime" type="time" value={paidTime} onChange={(e) => setPaidTime(e.target.value)} />
          </Field>
          <Field label="Notes" htmlFor="notes" className="sm:col-span-4" error={form.error("notes")}>
            <Textarea id="notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional, kept with the receipt" />
          </Field>
        </CardContent>
      </Card>

      <div className="flex flex-col items-end gap-2">
        {form.formError && (
          <p className="text-xs text-danger" role="alert">
            {form.formError}
          </p>
        )}
        <SubmitButton pending={form.pending} variant="brand" size="lg" disabled={!applied.greaterThan(0) || excess.greaterThan(0)}>
          Record {formatMoney(applied, currency)}
        </SubmitButton>
        {receipts > 1 && <p className="text-xs text-muted-foreground">{pluralize(receipts, "receipt")} will be issued, one per invoice.</p>}
      </div>
    </Form>
  );
}
