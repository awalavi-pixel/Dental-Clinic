import Link from "next/link";
import { ChevronLeft, ChevronRight, ReceiptText } from "lucide-react";
import { expenseReport, expenseYears } from "@/server/services/expenses";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/empty-state";
import { StatCard } from "@/components/stat-card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/table";
import { endOfMonth } from "@/lib/dates";
import { expenseCategoryLabels } from "@/lib/labels";
import { formatAmount, formatMoney, money } from "@/lib/money";
import { cn, pluralize } from "@/lib/utils";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function percent(share: number): string {
  if (share > 0 && share < 0.005) return "<1%";
  return `${Math.round(share * 100)}%`;
}

function monthRange(year: number, month: number): string {
  const first = `${year}-${String(month).padStart(2, "0")}-01`;
  return `from=${first}&to=${endOfMonth(first)}`;
}

/** Monthly and yearly expense report: one year month by month and category by category, then every year side by side. */
export async function ExpenseReportView({ year, today, currency }: { year: number; today: string; currency: string }) {
  const currentYear = Number(today.slice(0, 4));
  const [report, years] = await Promise.all([expenseReport(year), expenseYears()]);
  // The current year is averaged over the months so far, including this one.
  const monthsCounted = year < currentYear ? 12 : Number(today.slice(5, 7));
  const top = report.categories[0];
  const busiest = report.months.reduce((best, m) => (money(m.amount).greaterThan(money(best.amount)) ? m : best));

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold tabular-nums">
          {year}
          {year === currentYear && <span className="ml-2 text-sm font-normal text-muted-foreground">to date</span>}
        </h2>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href={`/expenses?tab=report&year=${year - 1}`}>
              <ChevronLeft /> {year - 1}
            </Link>
          </Button>
          {year < currentYear && (
            <Button variant="outline" size="sm" asChild>
              <Link href={`/expenses?tab=report&year=${year + 1}`}>
                {year + 1} <ChevronRight />
              </Link>
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label={`Spent in ${year}`} value={formatMoney(report.amount, currency)} hint={pluralize(report.count, "expense")} />
        <StatCard label="Monthly average" value={formatMoney(money(report.amount).div(monthsCounted), currency)} hint={`Over ${pluralize(monthsCounted, "month")}`} />
        <StatCard label="Largest category" value={top ? expenseCategoryLabels[top.category] : "—"} hint={top ? `${formatMoney(top.amount, currency)} · ${percent(top.share)} of the year` : undefined} />
        <StatCard label="Highest month" value={report.count ? MONTH_NAMES[busiest.month - 1] : "—"} hint={report.count ? formatMoney(busiest.amount, currency) : undefined} />
      </div>

      <Card className="overflow-hidden">
        <CardHeader>
          <div>
            <CardTitle>Month by month</CardTitle>
            <CardDescription>
              Amounts in {currency}, by the date paid. Removed expenses are not counted. Select a month or category to see its expenses.
            </CardDescription>
          </div>
        </CardHeader>
        {report.count === 0 ? (
          <EmptyState icon={ReceiptText} title={`No expenses in ${year}`} description="Expenses recorded with a date in this year appear here." />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Category</TH>
                {MONTHS.map((m) => (
                  <TH key={m} className="text-right">
                    {m}
                  </TH>
                ))}
                <TH className="text-right">Total</TH>
                <TH className="text-right">Share</TH>
              </tr>
            </THead>
            <TBody>
              {report.categories.map((c) => (
                <TR key={c.category}>
                  <TD className="whitespace-nowrap font-medium">
                    <Link href={`/expenses?category=${c.category}&from=${year}-01-01&to=${year}-12-31`} className="hover:text-brand">
                      {expenseCategoryLabels[c.category]}
                    </Link>
                  </TD>
                  {report.months.map((m) => {
                    const amount = m.byCategory[c.category];
                    return (
                      <TD key={m.month} className={cn("whitespace-nowrap text-right text-[13px] tabular-nums", !amount && "text-muted-foreground/50")}>
                        {amount ? formatAmount(amount) : "–"}
                      </TD>
                    );
                  })}
                  <TD className="whitespace-nowrap text-right font-semibold tabular-nums">{formatAmount(c.amount)}</TD>
                  <TD className="whitespace-nowrap text-right tabular-nums text-muted-foreground">{percent(c.share)}</TD>
                </TR>
              ))}
            </TBody>
            <tfoot>
              <tr className="bg-subtle font-semibold">
                <td className="px-4 py-3 pl-5">Total</td>
                {report.months.map((m) => (
                  <td key={m.month} className="whitespace-nowrap px-4 py-3 text-right text-[13px] tabular-nums">
                    {m.count ? (
                      <Link href={`/expenses?${monthRange(year, m.month)}`} className="hover:text-brand">
                        {formatAmount(m.amount)}
                      </Link>
                    ) : (
                      <span className="font-normal text-muted-foreground/50">–</span>
                    )}
                  </td>
                ))}
                <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{formatAmount(report.amount)}</td>
                <td className="px-4 py-3 pr-5 text-right tabular-nums text-muted-foreground">100%</td>
              </tr>
            </tfoot>
          </Table>
        )}
      </Card>

      <Card className="overflow-hidden">
        <CardHeader>
          <div>
            <CardTitle>Year by year</CardTitle>
            <CardDescription>The change is shown for complete years only.</CardDescription>
          </div>
        </CardHeader>
        {years.length === 0 ? (
          <EmptyState icon={ReceiptText} title="No expenses yet" description="Each year with recorded expenses is compared here." />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Year</TH>
                <TH className="text-right">Expenses</TH>
                <TH className="text-right">Amount ({currency})</TH>
                <TH className="text-right">Monthly average</TH>
                <TH className="text-right">Change on the year before</TH>
              </tr>
            </THead>
            <TBody>
              {years.map((y) => {
                const previous = years.find((p) => p.year === y.year - 1);
                const complete = y.year < currentYear;
                const change = complete && previous && !money(previous.amount).isZero() ? money(y.amount).minus(previous.amount).div(previous.amount).toNumber() : null;
                return (
                  <TR key={y.year}>
                    <TD className="font-medium tabular-nums">
                      <Link href={`/expenses?tab=report&year=${y.year}`} className={cn("hover:text-brand", y.year === year && "text-brand")}>
                        {y.year}
                      </Link>
                      {!complete && <span className="ml-1.5 text-xs font-normal text-muted-foreground">to date</span>}
                    </TD>
                    <TD className="text-right tabular-nums">{y.count}</TD>
                    <TD className="text-right font-medium tabular-nums">{formatAmount(y.amount)}</TD>
                    <TD className="text-right tabular-nums">{formatAmount(money(y.amount).div(y.year < currentYear ? 12 : Number(today.slice(5, 7))))}</TD>
                    <TD className={cn("text-right tabular-nums", change !== null && (change > 0 ? "text-danger" : "text-success"))}>
                      {change === null ? <span className="text-muted-foreground">—</span> : `${change > 0 ? "+" : change < 0 ? "−" : ""}${percent(Math.abs(change))}`}
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Card>
    </div>
  );
}
