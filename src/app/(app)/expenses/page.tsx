import type { Metadata } from "next";
import { can, getSettings, requireUser } from "@/server/auth";
import { expenseSummary } from "@/server/services/expenses";
import { storageStatus } from "@/server/storage";
import { PageHeader } from "@/components/page-header";
import { NoAccess } from "@/components/no-access";
import { LinkTabs } from "@/components/link-tabs";
import { StatCard } from "@/components/stat-card";
import { today as todayIn } from "@/lib/dates";
import { formatMoney, money } from "@/lib/money";
import { readEnum, readParam } from "@/lib/search-params";
import { pluralize } from "@/lib/utils";
import { ExpenseEditor } from "./expense-actions";
import { ExpenseList } from "./expense-list";
import { ExpenseReportView } from "./expense-report";

export const metadata: Metadata = { title: "Expenses" };

const TABS = ["list", "report"] as const;

export default async function ExpensesPage({ searchParams }: PageProps<"/expenses">) {
  const user = await requireUser();
  if (!can(user, "expenses.view")) return <NoAccess what="expenses" />;
  const [settings, sp] = await Promise.all([getSettings(), searchParams]);
  const today = todayIn(settings.timezone);
  const tab = readEnum(sp, "tab", TABS) ?? "list";
  const canManage = can(user, "expenses.manage");
  const storage = storageStatus();
  const record = canManage ? <ExpenseEditor today={today} currency={settings.currency} storage={storage} /> : null;
  const currentYear = Number(today.slice(0, 4));
  const requestedYear = Number(readParam(sp, "year"));
  const year = Number.isInteger(requestedYear) && requestedYear >= 2000 && requestedYear <= currentYear ? requestedYear : currentYear;

  return (
    <>
      <PageHeader title="Expenses" description="What the clinic pays out: rent, salaries, bills and purchases, with their receipts." actions={record} />
      <LinkTabs
        className="mb-6"
        active={tab}
        tabs={[
          { key: "list", label: "Expenses", href: "/expenses" },
          { key: "report", label: "Monthly & yearly report", href: "/expenses?tab=report" },
        ]}
      />
      {tab === "list" && (
        <>
          <SummaryCards today={today} currency={settings.currency} />
          <ExpenseList sp={sp} settings={settings} today={today} canManage={canManage} storage={storage} record={record} />
        </>
      )}
      {tab === "report" && <ExpenseReportView year={year} today={today} currency={settings.currency} />}
    </>
  );
}

/** This month, the monthly average and this year, plus expenses still missing a receipt. */
async function SummaryCards({ today, currency }: { today: string; currency: string }) {
  const summary = await expenseSummary(today);
  const currentYear = Number(today.slice(0, 4));
  const monthsSoFar = Number(today.slice(5, 7));
  return (
    <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
      <StatCard label="Spent this month" value={formatMoney(summary.thisMonth, currency)} hint={`Last month ${formatMoney(summary.lastMonth, currency)}`} />
      <StatCard label="Monthly average" value={formatMoney(money(summary.thisYear).div(monthsSoFar), currency)} hint={`Over ${pluralize(monthsSoFar, "month")} of ${currentYear}`} />
      <StatCard label="Spent this year" value={formatMoney(summary.thisYear, currency)} hint={`Since 1 January ${currentYear}`} />
      <StatCard
        label="Without a receipt"
        value={String(summary.withoutReceipt)}
        tone={summary.withoutReceipt ? "amber" : undefined}
        hint={summary.withoutReceipt ? `${pluralize(summary.withoutReceipt, "expense")} this year` : "Every expense this year has one"}
      />
    </div>
  );
}
