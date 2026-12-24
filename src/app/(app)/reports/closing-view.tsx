import Link from "@/components/link";
import { CalendarCheck } from "lucide-react";
import { can, type CurrentUser } from "@/server/auth";
import { lastOpeningCash, listClosingDays, type ClosingDay } from "@/server/services/closing";
import { closingReport } from "@/server/services/reports";
import type { ClinicSettings } from "@/server/services/settings";
import { Alert } from "@/components/alert";
import { EmptyState } from "@/components/empty-state";
import { MeasureTiles } from "@/components/measure-tiles";
import { ReportTableCard } from "@/components/report-table";
import { Table, TBody, TD, TH, THead, TR } from "@/components/table";
import { Badge } from "@/components/ui/badge";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { addDays, formatDate, formatDateTime, type DateString } from "@/lib/dates";
import { formatAmount, formatMoney, money } from "@/lib/money";
import { cn } from "@/lib/utils";
import { CloseDayButton, ReopenDayButton } from "./closing-actions";
import { openableLinks } from "./report-views";

const RECENT_DAYS = 14;

/** One day's totals, its cash count, and the days before it. */
export async function ClosingView({ day, today, settings, user }: { day: DateString; today: DateString; settings: ClinicSettings; user: CurrentUser }) {
  const { currency } = settings;
  const [report, recent, lastOpening] = await Promise.all([
    closingReport(day, settings),
    listClosingDays({ from: addDays(day, -(RECENT_DAYS - 1)), to: day }, settings.timezone),
    lastOpeningCash(day),
  ]);
  const { measures, tables } = openableLinks(user, report);
  const canManage = can(user, "closing.manage");

  return (
    <div className="space-y-6">
      <ClosingStatus
        cash={report.cash}
        isToday={day === today}
        settings={settings}
        action={
          canManage &&
          (report.cash.closing ? (
            <ReopenDayButton day={day} />
          ) : (
            <CloseDayButton day={day} received={report.cash.received} paidOut={report.cash.paidOut} lastOpening={lastOpening} currency={currency} />
          ))
        }
      />
      <MeasureTiles measures={measures} currency={currency} className="lg:grid-cols-3" />
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <div className="space-y-6">
          <ReportTableCard table={tables.cashDrawer} currency={currency} emptyText="" />
          <ReportTableCard table={tables.methodCollections} currency={currency} emptyText="No payments were received on this day." />
          <ReportTableCard table={tables.expenseBreakdown} currency={currency} emptyText="No expenses were paid on this day." />
        </div>
        <div className="space-y-6">
          <ReportTableCard table={tables.procedures} currency={currency} emptyText="No procedures were recorded on this day." />
          <ReportTableCard table={tables.byDentist} currency={currency} emptyText="No appointments on this day." />
        </div>
      </div>
      <RecentDays days={recent} day={day} currency={currency} />
    </div>
  );
}

function ClosingStatus({ cash, isToday, settings, action }: { cash: ClosingDay; isToday: boolean; settings: ClinicSettings; action: React.ReactNode }) {
  const { currency, timezone } = settings;
  if (!cash.closing) {
    return isToday ? (
      <Alert variant="info" title="Today is still open" action={action}>
        Once the last patient has left, count the cash and close the day.
      </Alert>
    ) : (
      <Alert variant="warning" title="This day was not closed" action={action}>
        Its cash has not been counted against the records.
      </Alert>
    );
  }
  const { closing } = cash;
  const by = `Closed by ${closing.closedByName ?? "a former staff member"} on ${formatDateTime(closing.closedAt, timezone)}`;
  if (cash.changedSince) {
    const expected = money(closing.openingCash).plus(cash.received).minus(cash.paidOut);
    return (
      <Alert variant="warning" title="Cash was recorded or changed after this day was closed" action={action}>
        {by}, when {formatMoney(closing.expectedCash, currency)} was expected. The records now expect {formatMoney(expected, currency)}. Reopen the day to count it again.
      </Alert>
    );
  }
  const difference = money(closing.difference);
  return difference.isZero() ? (
    <Alert variant="success" title={by} action={action}>
      {formatMoney(closing.countedCash, currency)} counted, as expected.
    </Alert>
  ) : (
    <Alert variant="warning" title={by} action={action}>
      {formatMoney(closing.countedCash, currency)} counted, {formatMoney(difference.abs(), currency)} {difference.isNegative() ? "short" : "over"}. Note: {closing.notes}
    </Alert>
  );
}

function RecentDays({ days, day, currency }: { days: ClosingDay[]; day: DateString; currency: string }) {
  const amount = (value: string | undefined) => (value === undefined ? <span className="text-muted-foreground">—</span> : formatAmount(value));
  return (
    <Card className="overflow-hidden">
      <CardHeader className="pb-4">
        <div>
          <CardTitle>Cash count, last {RECENT_DAYS} days</CardTitle>
          <CardDescription>
            To {formatDate(day)}, in {currency}. Days without any cash are left out.
          </CardDescription>
        </div>
      </CardHeader>
      {days.length === 0 ? (
        <EmptyState compact icon={CalendarCheck} title="No cash in these days" description="Days with cash payments or cash expenses appear here to be counted." />
      ) : (
        <Table>
          <THead>
            <tr>
              <TH className="border-t border-border">Day</TH>
              <TH className="border-t border-border text-right">Cash received</TH>
              <TH className="border-t border-border text-right">Cash expenses</TH>
              <TH className="border-t border-border text-right">Expected</TH>
              <TH className="border-t border-border text-right">Counted</TH>
              <TH className="border-t border-border text-right">Difference</TH>
              <TH className="border-t border-border">Status</TH>
            </tr>
          </THead>
          <TBody>
            {days.map((d) => {
              const difference = d.closing && money(d.closing.difference);
              return (
                <TR key={d.day}>
                  <TD className="whitespace-nowrap">
                    <Link href={`/reports?tab=closing&date=${d.day}`} className="font-medium hover:text-brand">
                      {formatDate(d.day)}
                    </Link>
                  </TD>
                  <TD className="text-right tabular-nums">{amount(d.received)}</TD>
                  <TD className="text-right tabular-nums">{amount(d.paidOut)}</TD>
                  <TD className="text-right tabular-nums">{amount(d.closing?.expectedCash)}</TD>
                  <TD className="text-right tabular-nums">{amount(d.closing?.countedCash)}</TD>
                  <TD className={cn("text-right tabular-nums", difference && !difference.isZero() && "font-medium text-red-700 dark:text-red-400")}>{amount(d.closing?.difference)}</TD>
                  <TD className="whitespace-nowrap">
                    {!d.closing ? <Badge tone="amber">Not closed</Badge> : d.changedSince ? <Badge tone="amber">Changed since closing</Badge> : <Badge tone="green">Closed</Badge>}
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      )}
    </Card>
  );
}
