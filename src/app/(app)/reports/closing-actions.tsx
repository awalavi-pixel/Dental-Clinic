"use client";
import { useState } from "react";
import { LockKeyhole, LockKeyholeOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, Form, SubmitButton, useActionForm } from "@/components/form";
import { ReasonDialog } from "@/components/reason-dialog";
import { closeDayAction, reopenDayAction } from "@/server/actions/closing";
import { formatDate, type DateString } from "@/lib/dates";
import { formatMoney, money } from "@/lib/money";
import { cn } from "@/lib/utils";
import { amount } from "@/lib/validation";

type CloseProps = {
  day: DateString;
  received: string;
  paidOut: string;
  /** The opening cash of the closing before this one, offered as a starting point. */
  lastOpening: { day: DateString; amount: string } | null;
  currency: string;
};

/** Counts the cash of a day and closes it. */
export function CloseDayButton(props: CloseProps) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="brand" size="sm">
          <LockKeyhole /> Close the day
        </Button>
      </DialogTrigger>
      <DialogContent>
        <CloseDayForm {...props} onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

function Line({ label, value, strong, className }: { label: string; value: string; strong?: boolean; className?: string }) {
  return (
    <div className={cn("flex justify-between gap-4", strong && "font-semibold", className)}>
      <dt className={strong ? undefined : "text-muted-foreground"}>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

// Rendered inside DialogContent, which unmounts on close: each opening starts afresh.
function CloseDayForm({ day, received, paidOut, lastOpening, currency, onDone }: CloseProps & { onDone: () => void }) {
  const [opening, setOpening] = useState(lastOpening ? money(lastOpening.amount).toString() : "");
  const [counted, setCounted] = useState("");
  const form = useActionForm(closeDayAction.bind(null, day), { onSuccess: onDone });

  const openingCash = amount().safeParse(opening);
  const countedCash = amount().safeParse(counted);
  const expected = openingCash.success ? money(openingCash.data).plus(received).minus(paidOut) : null;
  const difference = expected && countedCash.success ? money(countedCash.data).minus(expected) : null;
  const matches = difference?.isZero();

  return (
    <Form onSubmit={form.onSubmit} className="flex min-h-0 flex-1 flex-col">
      <DialogHeader>
        <DialogTitle>Close {formatDate(day)}</DialogTitle>
        <DialogDescription>Count the cash in the drawer and compare it with what the day&apos;s records say should be there.</DialogDescription>
      </DialogHeader>
      <DialogBody className="grid gap-4 overflow-y-auto sm:grid-cols-2">
        <Field
          label={`Opening cash (${currency})`}
          htmlFor="closing-opening"
          required
          error={form.error("openingCash")}
          hint={lastOpening ? `As on ${formatDate(lastOpening.day)}. Change it if today differed.` : "In the drawer before the first payment."}
        >
          <Input id="closing-opening" name="openingCash" inputMode="decimal" value={opening} onChange={(e) => setOpening(e.target.value)} autoFocus={!lastOpening} />
        </Field>
        <Field label={`Cash counted (${currency})`} htmlFor="closing-counted" required error={form.error("countedCash")} hint="Everything in the drawer now.">
          <Input id="closing-counted" name="countedCash" inputMode="decimal" value={counted} onChange={(e) => setCounted(e.target.value)} autoFocus={!!lastOpening} />
        </Field>
        <dl className="space-y-1.5 rounded-lg border border-border bg-subtle px-4 py-3 text-[13px] sm:col-span-2">
          <Line label="Cash received" value={formatMoney(received, currency)} />
          <Line label="Cash expenses" value={formatMoney(money(paidOut).negated(), currency)} />
          <Line label="Expected cash" value={expected ? formatMoney(expected, currency) : "—"} strong className="border-t border-border pt-1.5" />
          <Line
            label="Difference"
            value={!difference ? "—" : matches ? "None, the cash matches" : `${formatMoney(difference.abs(), currency)} ${difference.isNegative() ? "short" : "over"}`}
            strong
            className={difference ? (matches ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400") : undefined}
          />
        </dl>
        <Field label={difference && !matches ? "What explains the difference?" : "Notes"} htmlFor="closing-notes" required={!!difference && !matches} error={form.error("notes")} className="sm:col-span-2">
          <Textarea id="closing-notes" name="notes" rows={2} placeholder="e.g. PKR 500 change given from the drawer, not yet recorded as an expense" />
        </Field>
      </DialogBody>
      <DialogFooter>
        <Button variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <SubmitButton variant="brand" pending={form.pending}>
          Close the day
        </SubmitButton>
      </DialogFooter>
    </Form>
  );
}

export function ReopenDayButton({ day }: { day: DateString }) {
  return (
    <ReasonDialog
      title={`Reopen ${formatDate(day)}?`}
      description="The cash can then be counted again. The earlier count stays in the audit log with your reason."
      confirmLabel="Reopen the day"
      placeholder="e.g. A cash payment was recorded late"
      action={(reason) => reopenDayAction(day, reason)}
    >
      <Button variant="outline" size="sm">
        <LockKeyholeOpen /> Reopen
      </Button>
    </ReasonDialog>
  );
}
