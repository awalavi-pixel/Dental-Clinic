"use client";
import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FileInput, Input, Select } from "@/components/ui/input";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, SubmitButton, useActionForm } from "@/components/form";
import { ReasonDialog } from "@/components/reason-dialog";
import { createExpenseAction, removeExpenseAction, updateExpenseAction } from "@/server/actions/expenses";
import type { ExpenseRow } from "@/server/services/expenses";
import type { StorageStatus } from "@/server/storage";
import { PAYMENT_METHODS } from "@/lib/billing";
import { EXPENSE_CATEGORIES } from "@/lib/expenses";
import { formatFileSize, MAX_UPLOAD_BYTES, UPLOAD_ACCEPT } from "@/lib/files";
import { expenseCategoryLabels, paymentMethodLabels } from "@/lib/labels";
import { money } from "@/lib/money";

type EditableExpense = Pick<ExpenseRow, "id" | "expenseDate" | "category" | "amount" | "paymentMethod" | "description" | "paidTo" | "reference" | "hasReceipt" | "receiptName">;

type EditorProps = { expense?: EditableExpense; today: string; currency: string; storage: StorageStatus };

/** Records an expense or edits one. */
export function ExpenseEditor(props: EditorProps) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {props.expense ? (
          <Button variant="ghost" size="icon-sm" aria-label={`Edit expense: ${props.expense.description}`}>
            <Pencil />
          </Button>
        ) : (
          <Button variant="brand">
            <Plus /> Record expense
          </Button>
        )}
      </DialogTrigger>
      <DialogContent size="lg">
        <ExpenseForm {...props} onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

function receiptHint(expense: EditableExpense | undefined, storage: StorageStatus): React.ReactNode {
  if (storage.error) return `Receipts cannot be attached: ${storage.error}`;
  if (!storage.ready) return "File storage is not configured, so receipts cannot be attached. See the README (File storage).";
  if (expense?.hasReceipt) {
    return (
      <>
        Attached:{" "}
        <a href={`/expenses/${expense.id}/receipt`} target="_blank" rel="noreferrer" className="font-medium text-brand hover:underline">
          {expense.receiptName}
        </a>
        . Choosing a file replaces it.
      </>
    );
  }
  return `A photo or PDF of the bill, up to ${formatFileSize(MAX_UPLOAD_BYTES)}.`;
}

// Rendered inside DialogContent, which unmounts on close: each opening starts from the saved values, without old errors.
function ExpenseForm({ expense, today, currency, storage, onDone }: EditorProps & { onDone: () => void }) {
  const form = useActionForm(expense ? updateExpenseAction.bind(null, expense.id) : createExpenseAction, { onSuccess: onDone });
  const [fileError, setFileError] = useState<string | null>(null);

  return (
    <form onSubmit={form.onSubmit} className="flex min-h-0 flex-1 flex-col">
      <DialogHeader>
        <DialogTitle>{expense ? "Edit expense" : "Record an expense"}</DialogTitle>
        <DialogDescription>{expense ? "The change is kept in the audit log." : "Money the clinic has paid out. It counts in the expense reports from the date paid."}</DialogDescription>
      </DialogHeader>
      <DialogBody className="grid gap-4 overflow-y-auto sm:grid-cols-2">
        <Field label="Date paid" htmlFor="ex-date" required error={form.error("expenseDate")}>
          <Input id="ex-date" name="expenseDate" type="date" max={today} defaultValue={expense?.expenseDate ?? today} />
        </Field>
        <Field label="Category" htmlFor="ex-category" required error={form.error("category")}>
          <Select id="ex-category" name="category" defaultValue={expense?.category ?? ""}>
            <option value="" disabled>
              Choose a category
            </option>
            {EXPENSE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {expenseCategoryLabels[c]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={`Amount (${currency})`} htmlFor="ex-amount" required error={form.error("amount")}>
          <Input id="ex-amount" name="amount" inputMode="decimal" defaultValue={expense ? money(expense.amount).toString() : ""} autoFocus={!expense} />
        </Field>
        <Field label="Payment method" htmlFor="ex-method" required error={form.error("paymentMethod")}>
          <Select id="ex-method" name="paymentMethod" defaultValue={expense?.paymentMethod ?? "cash"}>
            {PAYMENT_METHODS.map((m) => (
              <option key={m} value={m}>
                {paymentMethodLabels[m]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Description" htmlFor="ex-description" required error={form.error("description")} className="sm:col-span-2">
          <Input id="ex-description" name="description" defaultValue={expense?.description} placeholder="e.g. Clinic rent for December" />
        </Field>
        <Field label="Paid to" htmlFor="ex-paidto" error={form.error("paidTo")}>
          <Input id="ex-paidto" name="paidTo" defaultValue={expense?.paidTo ?? ""} placeholder="Landlord, supplier or staff member" />
        </Field>
        <Field label="Reference" htmlFor="ex-ref" error={form.error("reference")}>
          <Input id="ex-ref" name="reference" defaultValue={expense?.reference ?? ""} placeholder="Bill, cheque or transaction number" />
        </Field>
        <Field
          label={expense?.hasReceipt ? "Replace receipt" : "Receipt"}
          htmlFor="ex-receipt"
          error={fileError ?? form.error("receipt")}
          hint={receiptHint(expense, storage)}
          className="sm:col-span-2"
        >
          <FileInput
            id="ex-receipt"
            name="receipt"
            accept={UPLOAD_ACCEPT}
            disabled={!storage.ready}
            aria-invalid={!!(fileError ?? form.error("receipt")) || undefined}
            onChange={(e) => {
              const file = e.currentTarget.files?.[0];
              // Refuse an oversized file here: the server would reject the whole request before reading the form.
              if (file && file.size > MAX_UPLOAD_BYTES) {
                setFileError(`This file is ${formatFileSize(file.size)}. Files can be up to ${formatFileSize(MAX_UPLOAD_BYTES)}.`);
                e.currentTarget.value = "";
              } else {
                setFileError(null);
              }
            }}
          />
        </Field>
      </DialogBody>
      <DialogFooter>
        <Button variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <SubmitButton variant="brand" pending={form.pending}>
          {expense ? "Save changes" : "Record expense"}
        </SubmitButton>
      </DialogFooter>
    </form>
  );
}

export function RemoveExpenseButton({ id, description }: { id: string; description: string }) {
  return (
    <ReasonDialog
      title="Remove this expense?"
      description={`"${description}" stops counting in totals and reports. It stays in the records, marked removed, with your reason.`}
      confirmLabel="Remove expense"
      placeholder="e.g. Entered twice"
      action={(reason) => removeExpenseAction(id, reason)}
    >
      <Button variant="ghost" size="icon-sm" aria-label={`Remove expense: ${description}`}>
        <Trash2 />
      </Button>
    </ReasonDialog>
  );
}
