import { addMonths, eachDay, formatDate, formatDateTime, formatRange, today as todayIn, WEEKDAYS, type DateRange, type DateString } from "@/lib/dates";
import { whyClosed } from "@/lib/days-off";
import { expenseCategoryLabels, paymentMethodLabels, registrationSourceLabels } from "@/lib/labels";
import { formatMoney, money, sum } from "@/lib/money";
import { previousRange, summaryTable, type Granularity, type Measure, type ReportCell, type ReportKey, type ReportTable } from "@/lib/reports";
import { pluralize } from "@/lib/utils";
import {
  appointmentsByPeriod,
  appointmentsByWeekday,
  appointmentSummary,
  dentistActivity,
  treatmentsPerformed,
  treatmentValue,
  type AppointmentCounts,
} from "./clinic-analytics";
import { getClosingDay, type ClosingDay } from "./closing";
import { listDaysOff } from "./days-off";
import {
  collectionsByMethod,
  expensesByCategory,
  financeByPeriod,
  financialSummary,
  outstandingOn,
  receivables,
  topPatients,
  revenueByDentist,
  revenueByTreatment,
  type FinancePeriod,
  type FinancialSummary,
} from "./finance-analytics";
import { countInactivePatients, patientRetention, patientsByPeriod, patientSummary, registrationsBySource, topReferrers, type PatientPeriod } from "./patient-analytics";
import type { ClinicSettings } from "./settings";

/**
 * The reports as headline measures and named tables. The screens and every export show the same ones,
 * so a downloaded report always matches what was on screen for the same dates.
 */

const share = (part: string | number, whole: string | number) => (money(whole).greaterThan(0) ? money(part).dividedBy(whole).toNumber() : null);
const totalOf = (amounts: string[]) => sum(amounts).toFixed(2);
const countOf = (values: number[]) => values.reduce((a, b) => a + b, 0);

export const PERIOD_TITLES: Record<Granularity, string> = { day: "Day by day", week: "Week by week", month: "Month by month", year: "Year by year" };

/* ------------------------------------------------------------ shared tables */

export function financeTable(title: string, periods: FinancePeriod[]): ReportTable {
  const column = (key: "billed" | "discounts" | "collected" | "expenses" | "net") => totalOf(periods.map((p) => p[key]));
  return {
    title,
    note: "Net is collected minus expenses.",
    columns: [
      { label: "Period", kind: "text" },
      { label: "Billed", kind: "money" },
      { label: "Discounts", kind: "money" },
      { label: "Collected", kind: "money" },
      { label: "Expenses", kind: "money" },
      { label: "Net", kind: "money" },
    ],
    rows: periods.map((p) => ({ cells: [p.title, p.billed, p.discounts, p.collected, p.expenses, p.net] })),
    total: ["Total", column("billed"), column("discounts"), column("collected"), column("expenses"), column("net")],
  };
}

export function patientsTable(title: string, periods: PatientPeriod[]): ReportTable {
  return {
    title,
    note: "New patients by registration date; patients seen and returning by visit date. A patient seen in several periods counts in each.",
    columns: [
      { label: "Period", kind: "text" },
      { label: "New patients", kind: "count" },
      { label: "Returning patients", kind: "count" },
      { label: "Patients seen", kind: "count" },
    ],
    rows: periods.map((p) => ({ cells: [p.title, p.added, p.returning, p.seen] })),
  };
}

type MethodRow = Awaited<ReturnType<typeof collectionsByMethod>>[number];

function methodTable(rows: MethodRow[], range: DateRange): ReportTable {
  const collected = totalOf(rows.map((m) => m.amount));
  return {
    title: "Collected by payment method",
    columns: [
      { label: "Method", kind: "text" },
      { label: "Payments", kind: "count" },
      { label: "Collected", kind: "money" },
      { label: "Share", kind: "percent" },
    ],
    rows: rows.map((m) => ({
      cells: [paymentMethodLabels[m.method], m.payments, m.amount, share(m.amount, collected)],
      href: `/billing?tab=payments&method=${m.method}&from=${range.from}&to=${range.to}`,
    })),
    total: ["Total", countOf(rows.map((m) => m.payments)), collected, rows.length ? 1 : null],
  };
}

type ExpenseRow = Awaited<ReturnType<typeof expensesByCategory>>[number];

function expenseTable(rows: ExpenseRow[], range: DateRange): ReportTable {
  const spent = totalOf(rows.map((e) => e.amount));
  return {
    title: "Expenses by category",
    columns: [
      { label: "Category", kind: "text" },
      { label: "Expenses", kind: "count" },
      { label: "Spent", kind: "money" },
      { label: "Share", kind: "percent" },
    ],
    rows: rows.map((e) => ({
      cells: [expenseCategoryLabels[e.category], e.expenses, e.amount, share(e.amount, spent)],
      href: `/expenses?category=${e.category}&from=${range.from}&to=${range.to}`,
    })),
    total: ["Total", countOf(rows.map((e) => e.expenses)), spent, rows.length ? 1 : null],
  };
}

type TreatmentRow = Awaited<ReturnType<typeof treatmentsPerformed>>[number];

function treatmentsTable(title: string, rows: TreatmentRow[], range: DateRange): ReportTable {
  return {
    title,
    columns: [
      { label: "Treatment", kind: "text" },
      { label: "Performed", kind: "count" },
      { label: "Completed", kind: "count" },
      { label: "Patients", kind: "count" },
    ],
    rows: rows.map((t) => ({
      cells: [t.name, t.count, t.completed, t.patients],
      href: t.treatmentId ? `/treatments?treatment=${t.treatmentId}&from=${range.from}&to=${range.to}` : undefined,
    })),
  };
}

/* --------------------------------------------------------------- financial */

/** What was invoiced, received and spent; `unpaid` is the part of the period's invoices still owed today. */
export function collectionProgress(f: FinancialSummary) {
  const paid = money(f.billed).minus(f.unpaid).toFixed(2);
  return { billed: f.billed, paid, unpaid: f.unpaid, share: share(paid, f.billed) };
}

export async function financialReport(range: DateRange, granularity: Granularity, settings: ClinicSettings) {
  const tz = settings.timezone;
  const today = todayIn(tz);
  const previous = previousRange(range);
  const periodEnd = range.to < today ? range.to : today;
  const [current, before, owedAtEnd, owedBefore, periods, byTreatment, byDentist, byMethod, byExpense, owed, bestPatients] = await Promise.all([
    financialSummary(range, tz),
    financialSummary(previous, tz),
    outstandingOn(periodEnd, tz),
    outstandingOn(previous.to, tz),
    financeByPeriod(range, granularity, tz),
    revenueByTreatment(range),
    revenueByDentist(range, tz),
    collectionsByMethod(range, tz),
    expensesByCategory(range),
    receivables(today),
    topPatients(10),
  ]);
  const dates = `from=${range.from}&to=${range.to}`;

  const measures: Measure[] = [
    { label: "Billed revenue", kind: "money", value: current.billed, previous: before.billed, better: "up", detail: pluralize(current.invoices, "invoice"), href: `/billing?${dates}` },
    { label: "Collected payments", kind: "money", value: current.collected, previous: before.collected, better: "up", detail: pluralize(current.payments, "payment"), href: `/billing?tab=payments&${dates}` },
    { label: "Outstanding receivables", kind: "money", value: owedAtEnd, previous: owedBefore, better: "down", detail: `Owed on ${formatDate(periodEnd)}`, href: "/billing?tab=outstanding" },
    { label: "Discounts given", kind: "money", value: current.discounts, previous: before.discounts, better: "down", href: `/billing?tab=discounts&${dates}` },
    { label: "Expenses", kind: "money", value: current.expenses, previous: before.expenses, better: "down", detail: pluralize(current.expenseCount, "expense"), href: `/expenses?${dates}` },
    { label: "Net operating balance", kind: "money", value: current.net, previous: before.net, better: "up", detail: "Collected minus expenses" },
  ];

  const treatmentRevenue: ReportTable = {
    title: "Billed by treatment",
    note: "After discounts. A discount on a whole invoice is shared across its treatments.",
    columns: [
      { label: "Treatment", kind: "text" },
      { label: "Quantity", kind: "count" },
      { label: "Billed", kind: "money" },
      { label: "Share", kind: "percent" },
    ],
    rows: byTreatment.map((t) => ({ cells: [t.name, t.quantity, t.amount, share(t.amount, current.billed)] })),
    total: ["Total", countOf(byTreatment.map((t) => t.quantity)), totalOf(byTreatment.map((t) => t.amount)), byTreatment.length ? 1 : null],
  };

  const dentistRevenue: ReportTable = {
    title: "Billed and collected by dentist",
    note: "By the dentist named on the invoice.",
    columns: [
      { label: "Dentist", kind: "text" },
      { label: "Invoices", kind: "count" },
      { label: "Billed", kind: "money" },
      { label: "Collected", kind: "money" },
    ],
    rows: byDentist.map((d) => ({ cells: [d.name ?? "No dentist on the invoice", d.invoices, d.billed, d.collected], href: d.dentistId ? `/staff/${d.dentistId}` : undefined })),
    total: ["Total", countOf(byDentist.map((d) => d.invoices)), totalOf(byDentist.map((d) => d.billed)), totalOf(byDentist.map((d) => d.collected))],
  };

  const ages = [
    ["Up to 30 days", "current"],
    ["31 to 60 days", "days31to60"],
    ["61 to 90 days", "days61to90"],
    ["Over 90 days", "over90"],
  ] as const;
  const outstanding: ReportTable = {
    title: "Outstanding receivables by age",
    note: `Everything patients owe on ${formatDate(today)}, whatever the period above, by days since the invoice.`,
    columns: [
      { label: "Age of the invoice", kind: "text" },
      { label: "Invoices", kind: "count" },
      { label: "Owed", kind: "money" },
      { label: "Share", kind: "percent" },
    ],
    rows: ages.map(([label, key]) => ({ cells: [label, owed.counts[key], owed.amounts[key], share(owed.amounts[key], owed.amount)] })),
    total: ["Total", owed.invoices, owed.amount, owed.invoices ? 1 : null],
  };

  const lifetimeValue: ReportTable = {
    title: "Patient lifetime value",
    note: "The 10 patients who have paid the most since they first came, whatever the period above.",
    columns: [
      { label: "Patient", kind: "text" },
      { label: "Patient ID", kind: "text" },
      { label: "Billed", kind: "money" },
      { label: "Paid", kind: "money" },
    ],
    rows: bestPatients.map((p) => ({ cells: [p.name, p.patientCode, p.billed, p.paid], href: `/patients/${p.patientId}?tab=billing` })),
  };

  return {
    previous,
    measures,
    note: "Billed revenue is what patients were invoiced, after discounts. Collected payments are money received in the period, whenever it was invoiced; they are not profit. Outstanding receivables are what patients still owed at the end of the period.",
    periods,
    tables: {
      byPeriod: financeTable(PERIOD_TITLES[granularity], periods),
      treatmentRevenue,
      dentistRevenue,
      methodCollections: methodTable(byMethod, range),
      expenseBreakdown: expenseTable(byExpense, range),
      outstanding,
      lifetimeValue,
    },
  };
}

/* ---------------------------------------------------------------- patients */

export async function patientsReport(range: DateRange, granularity: Granularity, settings: ClinicSettings) {
  const today = todayIn(settings.timezone);
  const previous = previousRange(range);
  const months = settings.inactivePatientMonths;
  const retentionDate = range.to < today ? range.to : today;
  const [current, before, inactive, retention, periods, treatments, sources, referrers] = await Promise.all([
    patientSummary(range),
    patientSummary(previous),
    countInactivePatients(addMonths(today, -months)),
    patientRetention(retentionDate, months),
    patientsByPeriod(range, granularity),
    treatmentsPerformed(range),
    registrationsBySource(range),
    topReferrers(range, 15),
  ]);

  const measures: Measure[] = [
    { label: "Registered patients", kind: "count", value: current.registered, previous: before.registered, better: "up", detail: `On ${formatDate(range.to < today ? range.to : today)}`, href: "/patients" },
    {
      label: "New patients",
      kind: "count",
      value: current.added,
      previous: before.added,
      better: "up",
      detail: "Registered in this period",
      href: `/patients?regFrom=${range.from}&regTo=${range.to}&sort=registered&dir=desc`,
    },
    { label: "Patients seen", kind: "count", value: current.seen, previous: before.seen, better: "up", detail: "With at least one visit" },
    { label: "Returning patients", kind: "count", value: current.returning, previous: before.returning, better: "up", detail: "Seen before this period too" },
    { label: "Inactive patients", kind: "count", value: inactive, detail: `Marked inactive, or not seen for ${months} months`, href: "/patients?status=inactive" },
    {
      label: "Patient retention",
      kind: "percent",
      value: share(retention.cameBack, retention.seenBefore),
      detail: retention.seenBefore ? `${retention.cameBack} of ${pluralize(retention.seenBefore, "patient")} came back within ${months} months` : `Needs more than ${months} months of visits`,
    },
  ];

  const acquisition: ReportTable = {
    title: "How new patients found the clinic",
    columns: [
      { label: "Source", kind: "text" },
      { label: "New patients", kind: "count" },
      { label: "Share", kind: "percent" },
    ],
    rows: sources.map((s) => ({ cells: [registrationSourceLabels[s.source], s.patients, share(s.patients, current.added)] })),
    total: ["Total", current.added, sources.length ? 1 : null],
  };

  const referralTable: ReportTable = {
    title: "Who referred new patients",
    note: "The 15 people who referred the most patients registered in this period.",
    columns: [
      { label: "Referred by", kind: "text" },
      { label: "Patient ID", kind: "text" },
      { label: "New patients", kind: "count" },
    ],
    rows: referrers.map((r) => ({ cells: [r.name, r.patientCode, r.referred], href: r.patientId ? `/patients/${r.patientId}` : undefined })),
  };

  return {
    previous,
    measures,
    note: `Retention looks at the patients seen in the ${months} months up to ${formatDate(addMonths(retentionDate, -months))} and counts those who came back in the ${months} months after.`,
    periods,
    tables: {
      byPeriod: patientsTable("New and returning patients", periods),
      popularTreatments: treatmentsTable("Most popular treatments", treatments, range),
      acquisition,
      referralTable,
    },
  };
}

/* -------------------------------------------------------------- operations */

/** Appointments kept per working day up to today; closed days and days still to come would dilute the average. */
async function perWorkingDay({ from, to }: DateRange, settings: ClinicSettings, today: DateString): Promise<string | null> {
  const soFar = { from, to: to < today ? to : today };
  if (soFar.from > soFar.to) return null;
  const daysOff = await listDaysOff(soFar);
  const days = eachDay(soFar.from, soFar.to).filter((d) => !whyClosed(d, null, settings.workingDays, daysOff)).length;
  if (!days) return null;
  const { booked, cancelled } = await appointmentSummary(soFar, settings.timezone);
  return ((booked - cancelled) / days).toFixed(1);
}

const rate = (part: number, counts: AppointmentCounts) => (counts.booked ? `${Math.round((part / counts.booked) * 100)}% of booked` : undefined);

/** Money figures are included only for people who may see financial reports. */
export async function operationsReport(range: DateRange, granularity: Granularity, settings: ClinicSettings, { withMoney }: { withMoney: boolean }) {
  const tz = settings.timezone;
  const today = todayIn(tz);
  const previous = previousRange(range);
  const [current, before, perDay, perDayBefore, value, valueBefore, periods, weekdays, dentists, finance] = await Promise.all([
    appointmentSummary(range, tz),
    appointmentSummary(previous, tz),
    perWorkingDay(range, settings, today),
    perWorkingDay(previous, settings, today),
    treatmentValue(range),
    treatmentValue(previous),
    appointmentsByPeriod(range, granularity, tz),
    appointmentsByWeekday(range, tz),
    dentistActivity(range, tz),
    withMoney ? Promise.all([financialSummary(range, tz), financialSummary(previous, tz), revenueByDentist(range, tz)]) : null,
  ]);
  const open = (c: AppointmentCounts) => c.expected + c.inClinic;
  const perPatient = (f: FinancialSummary) => (f.patients ? money(f.billed).dividedBy(f.patients).toFixed(2) : null);
  const dates = `from=${range.from}&to=${range.to}`;

  const measures: Measure[] = [
    { label: "Appointments booked", kind: "count", value: current.booked, previous: before.booked, better: "up", detail: open(current) ? `${open(current)} still open` : undefined, href: `/appointments?${dates}` },
    { label: "Completed", kind: "count", value: current.completed, previous: before.completed, better: "up", detail: rate(current.completed, current), href: `/appointments?status=completed&${dates}` },
    { label: "Cancelled", kind: "count", value: current.cancelled, previous: before.cancelled, better: "down", detail: rate(current.cancelled, current), href: `/appointments?status=cancelled&${dates}` },
    { label: "No-shows", kind: "count", value: current.noShow, previous: before.noShow, better: "down", detail: rate(current.noShow, current), href: `/appointments?status=no_show&${dates}` },
    { label: "Appointments per working day", kind: "decimal", value: perDay, previous: perDayBefore, better: "up", detail: "Cancelled ones left out" },
    { label: "Treatments performed", kind: "count", value: value.treatments, previous: valueBefore.treatments, better: "up" },
    ...(finance
      ? ([
          { label: "Average treatment value", kind: "money", value: value.treatments ? value.average : null, previous: valueBefore.treatments ? valueBefore.average : null, better: "up", detail: "Charge per treatment, before discounts" },
          { label: "Average revenue per patient", kind: "money", value: perPatient(finance[0]), previous: perPatient(finance[1]), better: "up", detail: `Billed, over ${pluralize(finance[0].patients, "patient")}` },
        ] satisfies Measure[])
      : []),
  ];

  const byPeriod: ReportTable = {
    title: "Appointments over time",
    columns: [
      { label: "Period", kind: "text" },
      { label: "Booked", kind: "count" },
      { label: "Completed", kind: "count" },
      { label: "Cancelled", kind: "count" },
      { label: "No-shows", kind: "count" },
    ],
    rows: periods.map((p) => ({ cells: [p.title, p.booked, p.completed, p.cancelled, p.noShow] })),
    total: ["Total", current.booked, current.completed, current.cancelled, current.noShow],
  };

  // Monday first; days the clinic is closed appear only if something was booked on them.
  const byWeekday: ReportTable = {
    title: "Busiest days of the week",
    columns: [
      { label: "Day", kind: "text" },
      { label: "Booked", kind: "count" },
      { label: "Completed", kind: "count" },
      { label: "Cancelled or no-show", kind: "count" },
    ],
    rows: [1, 2, 3, 4, 5, 6, 0]
      .filter((d) => settings.workingDays.includes(d) || weekdays.has(d))
      .map((d) => {
        const w = weekdays.get(d);
        return { cells: [WEEKDAYS[d], w?.booked ?? 0, w?.completed ?? 0, (w?.cancelled ?? 0) + (w?.noShow ?? 0)] };
      }),
  };

  const revenueBy = new Map(finance?.[2].map((r) => [r.dentistId, r]));
  const dentistPerformance: ReportTable = {
    title: "Dentist performance",
    columns: [
      { label: "Dentist", kind: "text" },
      { label: "Completed", kind: "count" },
      { label: "Cancelled", kind: "count" },
      { label: "No-shows", kind: "count" },
      { label: "Patients seen", kind: "count" },
      { label: "Treatments", kind: "count" },
      ...(finance
        ? ([
            { label: "Billed", kind: "money" },
            { label: "Collected", kind: "money" },
          ] as const)
        : []),
    ],
    rows: dentists.map((d) => {
      const revenue = revenueBy.get(d.dentistId);
      const cells: ReportCell[] = [d.name, d.completed, d.cancelled, d.noShow, d.patients, d.treatments];
      return { cells: finance ? [...cells, revenue?.billed ?? "0.00", revenue?.collected ?? "0.00"] : cells, href: `/staff/${d.dentistId}` };
    }),
  };

  return { previous, measures, note: undefined, periods, tables: { byPeriod, dentistPerformance, byWeekday } };
}

/* ----------------------------------------------------------- daily closing */

function cashTable({ received, paidOut, closing }: ClosingDay, settings: ClinicSettings): ReportTable {
  const cash = (label: string, amount: string | null) => ({ cells: [label, amount] });
  return {
    title: "Cash drawer",
    note: closing
      ? `Closed by ${closing.closedByName ?? "a former staff member"} on ${formatDateTime(closing.closedAt, settings.timezone)}.${closing.notes ? ` Note: ${closing.notes}` : ""}`
      : "The cash has not been counted yet.",
    columns: [
      { label: "", kind: "text" },
      { label: "Amount", kind: "money" },
    ],
    rows: closing
      ? [
          cash("Opening cash", closing.openingCash),
          cash("Cash received", received),
          cash("Cash expenses", money(paidOut).negated().toFixed(2)),
          cash("Expected cash", closing.expectedCash),
          cash("Counted cash", closing.countedCash),
          cash("Difference", closing.difference),
        ]
      : [cash("Cash received", received), cash("Cash expenses", money(paidOut).negated().toFixed(2))],
  };
}

export async function closingReport(day: DateString, settings: ClinicSettings) {
  const tz = settings.timezone;
  const range = { from: day, to: day };
  const [finance, appointments, byMethod, byExpense, treatments, dentists, owed, cash] = await Promise.all([
    financialSummary(range, tz),
    appointmentSummary(range, tz),
    collectionsByMethod(range, tz),
    expensesByCategory(range),
    treatmentsPerformed(range),
    dentistActivity(range, tz),
    outstandingOn(day, tz),
    getClosingDay(day, tz),
  ]);
  const completed = countOf(treatments.map((t) => t.completed));
  const inProgress = countOf(treatments.map((t) => t.count)) - completed;
  const other = money(finance.collected).minus(cash.received).toFixed(2);
  const dates = `from=${day}&to=${day}`;
  const outcomes = [`${appointments.completed} completed`, appointments.cancelled && `${appointments.cancelled} cancelled`, appointments.noShow && pluralize(appointments.noShow, "no-show")];

  const measures: Measure[] = [
    { label: "Appointments", kind: "count", value: appointments.booked, detail: outcomes.filter(Boolean).join(", "), href: `/appointments?${dates}` },
    { label: "Procedures completed", kind: "count", value: completed, detail: inProgress ? `${inProgress} more in progress` : undefined, href: `/treatments?${dates}` },
    { label: "Billed", kind: "money", value: finance.billed, detail: `${pluralize(finance.invoices, "invoice")}, ${formatMoney(finance.unpaid, settings.currency)} still unpaid`, href: `/billing?${dates}` },
    { label: "Cash collected", kind: "money", value: cash.received, href: `/billing?tab=payments&method=cash&${dates}` },
    { label: "Bank, card and other collections", kind: "money", value: other, href: `/billing?tab=payments&${dates}` },
    { label: "Discounts given", kind: "money", value: finance.discounts, detail: "On the day's invoices", href: `/billing?tab=discounts&${dates}` },
    { label: "Expenses", kind: "money", value: finance.expenses, detail: pluralize(finance.expenseCount, "expense"), href: `/expenses?${dates}` },
    { label: "Net for the day", kind: "money", value: finance.net, detail: `${formatMoney(finance.collected, settings.currency)} collected, minus expenses` },
    { label: "Outstanding balances", kind: "money", value: owed, detail: "Owed by all patients at the end of the day", href: "/billing?tab=outstanding" },
  ];

  const byDentist: ReportTable = {
    title: "Appointments by dentist",
    columns: [
      { label: "Dentist", kind: "text" },
      { label: "Booked", kind: "count" },
      { label: "Completed", kind: "count" },
      { label: "Procedures", kind: "count" },
    ],
    rows: dentists.map((d) => ({ cells: [d.name, d.booked, d.completed, d.treatments], href: `/staff/${d.dentistId}` })),
  };

  return {
    measures,
    note: undefined,
    cash,
    tables: {
      cashDrawer: cashTable(cash, settings),
      methodCollections: methodTable(byMethod, range),
      procedures: treatmentsTable("Procedures", treatments, range),
      byDentist,
      expenseBreakdown: expenseTable(byExpense, range),
    },
  };
}

/* ----------------------------------------------------------------- exports */

export type ExportedReport = {
  title: string;
  period: string;
  /** Used in the file name, e.g. "financial-2026-12-01-to-2026-12-22". */
  slug: string;
  tables: ReportTable[];
};

/** A whole report as a list of tables, starting with the summary, for a file or a printout. */
export async function buildExport(report: ReportKey, range: DateRange, settings: ClinicSettings, options: { granularity: Granularity; withMoney: boolean }): Promise<ExportedReport> {
  const whole = (title: string, built: { measures: Measure[]; note?: string; previous?: DateRange; tables: Record<string, ReportTable> }): ExportedReport => ({
    title,
    period: formatRange(range),
    slug: `${report}-${range.from}${range.to === range.from ? "" : `-to-${range.to}`}`,
    tables: [summaryTable(built.measures, built.previous ?? null, built.note), ...Object.values(built.tables)],
  });
  switch (report) {
    case "financial":
      return whole("Financial report", await financialReport(range, options.granularity, settings));
    case "patients":
      return whole("Patient report", await patientsReport(range, options.granularity, settings));
    case "operations":
      return whole("Operations report", await operationsReport(range, options.granularity, settings, options));
    case "closing":
      return whole("Daily closing report", await closingReport(range.to, settings));
  }
}
