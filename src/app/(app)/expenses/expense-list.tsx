import { Paperclip, ReceiptText } from "lucide-react";
import { EXPENSES_PAGE_SIZE, listExpenses } from "@/server/services/expenses";
import type { ClinicSettings } from "@/server/services/settings";
import type { StorageStatus } from "@/server/storage";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/empty-state";
import { Pagination } from "@/components/pagination";
import { Table, TBody, TD, TH, THead, TR } from "@/components/table";
import { ClearFilters, DateParam, SearchParamInput, SelectParam } from "@/components/url-filters";
import { PAYMENT_METHODS } from "@/lib/billing";
import { formatDate, formatDateTime } from "@/lib/dates";
import { EXPENSE_CATEGORIES } from "@/lib/expenses";
import { expenseCategoryLabels, paymentMethodLabels } from "@/lib/labels";
import { formatMoney } from "@/lib/money";
import { flatParams, readDate, readEnum, readPage, readParam, type SearchParams } from "@/lib/search-params";
import { cn, pluralize } from "@/lib/utils";
import { ExpenseEditor, RemoveExpenseButton } from "./expense-actions";

export const EXPENSE_FILTER_KEYS = ["q", "category", "method", "from", "to", "view"];

export async function ExpenseList({
  sp,
  settings,
  today,
  canManage,
  storage,
  record,
}: {
  sp: SearchParams;
  settings: ClinicSettings;
  today: string;
  canManage: boolean;
  storage: StorageStatus;
  record: React.ReactNode;
}) {
  const page = readPage(sp);
  const removed = readParam(sp, "view") === "removed";
  const { rows, total, amount } = await listExpenses({
    q: readParam(sp, "q")?.slice(0, 100),
    category: readEnum(sp, "category", EXPENSE_CATEGORIES),
    method: readEnum(sp, "method", PAYMENT_METHODS),
    from: readDate(sp, "from"),
    to: readDate(sp, "to"),
    removed,
    page,
  });
  const filtered = EXPENSE_FILTER_KEYS.some((k) => readParam(sp, k));
  const currency = settings.currency;
  const editable = canManage && !removed;

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-col gap-2 border-b border-border p-4 2xl:flex-row 2xl:items-center">
        <SearchParamInput placeholder="Description, paid to or reference" className="2xl:max-w-xs" />
        <div className="flex flex-wrap items-center gap-2">
          <SelectParam name="category" placeholder="All categories" options={EXPENSE_CATEGORIES.map((c) => ({ value: c, label: expenseCategoryLabels[c] }))} />
          <SelectParam name="method" placeholder="Any method" options={PAYMENT_METHODS.map((m) => ({ value: m, label: paymentMethodLabels[m] }))} />
          <DateParam name="from" label="From" />
          <DateParam name="to" label="to" />
          <SelectParam name="view" placeholder="Current expenses" options={[{ value: "removed", label: "Removed expenses" }]} />
          <ClearFilters keys={EXPENSE_FILTER_KEYS} />
        </div>
      </div>
      {rows.length === 0 ? (
        filtered ? (
          <EmptyState icon={ReceiptText} title={removed ? "No removed expenses" : "No expenses match"} description={removed ? "Expenses removed from the books are listed here with the reason." : "Try another search or clear the filters."} />
        ) : (
          <EmptyState icon={ReceiptText} title="No expenses recorded yet" description="Record rent, salaries, bills and purchases as they are paid to see where the money goes each month." action={record} />
        )
      ) : (
        <>
          <Table>
            <THead>
              <tr>
                <TH>Date paid</TH>
                <TH>Category</TH>
                <TH>Description</TH>
                <TH>Payment</TH>
                <TH className="text-right">Amount</TH>
                <TH>Receipt</TH>
                {editable && <TH />}
              </tr>
            </THead>
            <TBody>
              {rows.map((e) => (
                <TR key={e.id}>
                  <TD className="whitespace-nowrap">
                    {formatDate(e.expenseDate)}
                    <span className="block text-xs text-muted-foreground">{e.recordedByName ?? "—"}</span>
                  </TD>
                  <TD className="whitespace-nowrap">{expenseCategoryLabels[e.category]}</TD>
                  <TD className="min-w-56 max-w-md">
                    <span className={cn("font-medium", removed && "line-through decoration-muted-foreground")}>{e.description}</span>
                    {(e.paidTo || e.reference) && (
                      <span className="block text-xs text-muted-foreground">{[e.paidTo, e.reference && `Ref ${e.reference}`].filter(Boolean).join(" · ")}</span>
                    )}
                    {e.deletedAt && (
                      <span className="mt-1 block text-xs text-danger">
                        Removed {formatDateTime(e.deletedAt, settings.timezone)} by {e.deletedByName ?? "—"}: {e.deleteReason}
                      </span>
                    )}
                  </TD>
                  <TD className="whitespace-nowrap">{paymentMethodLabels[e.paymentMethod]}</TD>
                  <TD className="whitespace-nowrap text-right font-medium tabular-nums">{formatMoney(e.amount, currency)}</TD>
                  <TD className="whitespace-nowrap">
                    {e.hasReceipt ? (
                      <a href={`/expenses/${e.id}/receipt`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[13px] font-medium text-brand hover:underline" title={e.receiptName ?? undefined}>
                        <Paperclip className="size-3.5" /> View
                      </a>
                    ) : (
                      <span className="text-[13px] text-muted-foreground">None</span>
                    )}
                  </TD>
                  {editable && (
                    <TD>
                      <div className="flex justify-end gap-1">
                        <ExpenseEditor expense={e} today={today} currency={currency} storage={storage} />
                        <RemoveExpenseButton id={e.id} description={e.description} />
                      </div>
                    </TD>
                  )}
                </TR>
              ))}
            </TBody>
            <tfoot>
              <tr className="bg-subtle">
                <td colSpan={4} className="px-4 py-3 text-[13px] text-muted-foreground first:pl-5">
                  {removed ? "Removed, not counted in totals" : filtered ? "Total for these filters" : "Total of all expenses"} · {pluralize(total, "expense")}
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums">{formatMoney(amount, currency)}</td>
                <td colSpan={editable ? 2 : 1} />
              </tr>
            </tfoot>
          </Table>
          <Pagination page={page} pageSize={EXPENSES_PAGE_SIZE} total={total} params={flatParams(sp)} basePath="/expenses" />
        </>
      )}
    </Card>
  );
}
