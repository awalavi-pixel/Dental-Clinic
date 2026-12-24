import Link from "@/components/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { CreditCard, FileDown, Pencil, Printer } from "lucide-react";
import { can, getSettings, requireUser } from "@/server/auth";
import { getInvoice, type InvoiceDetail } from "@/server/services/billing-reads";
import { NoAccess } from "@/components/no-access";
import { Alert } from "@/components/alert";
import { ShareButton } from "@/components/share-button";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/table";
import { formatDate, formatDateTime, today } from "@/lib/dates";
import { formatMoney, money } from "@/lib/money";
import { invoiceStatusMeta, paymentMethodLabels } from "@/lib/labels";
import { readParam } from "@/lib/search-params";
import { formatTeeth, type ToothNotation } from "@/lib/teeth";
import { cn, fillTemplate, internationalNumber } from "@/lib/utils";
import { PaymentReminderButton, VoidInvoiceButton, VoidPaymentButton } from "../../billing-actions";

export async function generateMetadata({ params }: PageProps<"/billing/invoices/[id]">): Promise<Metadata> {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return { title: "Invoice" };
  const user = await requireUser();
  if (!can(user, "billing.view")) return { title: "Invoice" };
  const invoice = await getInvoice(id);
  return { title: invoice ? invoice.invoiceNumber : "Invoice" };
}

export default async function InvoicePage({ params, searchParams }: PageProps<"/billing/invoices/[id]">) {
  const user = await requireUser();
  if (!can(user, "billing.view")) return <NoAccess what="billing" />;
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [invoice, settings, sp] = await Promise.all([getInvoice(id), getSettings(), searchParams]);
  if (!invoice) notFound();

  const currency = settings.currency;
  const tz = settings.timezone;
  const notation = settings.toothNumbering as ToothNotation;
  const isVoid = invoice.status === "void";
  const balance = money(invoice.balance);
  const open = !isVoid && balance.greaterThan(0);
  const overdue = open && !!invoice.dueDate && invoice.dueDate < today(tz);
  const activePayments = invoice.payments.filter((p) => p.status === "completed");
  const discountTotal = money(invoice.itemDiscountTotal).plus(invoice.invoiceDiscountAmount);
  const canCollect = open && !invoice.patient.archived && can(user, "payments.record");
  const canCorrect = !isVoid && !invoice.patient.archived && can(user, "billing.create");
  const canVoidInvoice = !isVoid && activePayments.length === 0 && can(user, "payments.void");
  const canVoidPayment = can(user, "payments.void");
  const paidReceipt = readParam(sp, "paid");

  const reminder = open
    ? fillTemplate(settings.whatsappPaymentTemplate, {
        patient: invoice.patient.fullName,
        clinic: settings.name,
        amount: formatMoney(balance, currency),
        invoice: invoice.invoiceNumber,
        phone: settings.phone,
      })
    : null;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {readParam(sp, "created") && (
        <Alert variant="success" title={`Invoice ${invoice.invoiceNumber} created`}>
          {activePayments.length ? `Payment recorded on receipt ${activePayments[0].receiptNumber}. ` : ""}Download the PDF to print it or share it with the patient.
        </Alert>
      )}
      {readParam(sp, "updated") && <Alert variant="success" title="Invoice corrected">The previous version is kept in the audit log; payments already received are unchanged.</Alert>}
      {paidReceipt && <Alert variant="success" title={`Payment received — receipt ${paidReceipt}`}>{open ? `${formatMoney(balance, currency)} is still due on this invoice.` : "The invoice is now fully paid."}</Alert>}
      {isVoid && (
        <Alert variant="warning" title="This invoice is void">
          Voided {formatDateTime(invoice.voidedAt, tz)}
          {invoice.voidedByName ? ` by ${invoice.voidedByName}` : ""} — {invoice.voidReason}. It is kept for the record and excluded from totals.
        </Alert>
      )}

      <section className="rounded-2xl border border-border bg-card shadow-card">
        <div className="flex flex-col gap-5 p-5 sm:p-6 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-mono text-[22px] font-semibold tracking-tight">{invoice.invoiceNumber}</h1>
              <StatusBadge meta={invoiceStatusMeta} value={invoice.status} />
              {overdue && <Badge tone="red">Overdue</Badge>}
            </div>
            <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted-foreground">
              <Link href={`/patients/${invoice.patientId}?tab=billing`} className="font-medium text-foreground hover:text-brand">
                {invoice.patient.fullName}
              </Link>
              <span className="font-mono">{invoice.patient.patientCode}</span>
              <span>{invoice.patient.phone}</span>
              {invoice.patient.archived && <Badge tone="red">Archived</Badge>}
            </p>
            <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[13px] text-muted-foreground">
              <span>Issued {formatDate(invoice.issueDate, "long")}</span>
              <span>{invoice.dueDate ? `Due ${formatDate(invoice.dueDate, "long")}` : "Due on receipt"}</span>
              {invoice.dentistName && <span>Dentist: {invoice.dentistName}</span>}
              {invoice.visitDate && <span>Visit of {formatDate(invoice.visitDate)}</span>}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 lg:justify-end">
            <Button variant="outline" size="sm" asChild>
              <a href={`/billing/invoices/${invoice.id}/pdf`} target="_blank" rel="noreferrer">
                <FileDown /> PDF
              </a>
            </Button>
            <ShareButton href={`/billing/invoices/${invoice.id}/pdf`} />
            {canCorrect && (
              <Button variant="outline" size="sm" asChild>
                <Link href={`/billing/invoices/${invoice.id}/edit`}>
                  <Pencil /> Correct
                </Link>
              </Button>
            )}
            {canVoidInvoice && <VoidInvoiceButton invoiceId={invoice.id} invoiceNumber={invoice.invoiceNumber} />}
            {canCollect && (
              <Button variant="brand" size="sm" asChild>
                <Link href={`/billing/payments/new?patient=${invoice.patientId}&invoice=${invoice.id}`}>
                  <CreditCard /> Record payment
                </Link>
              </Button>
            )}
          </div>
        </div>
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-b-2xl border-t border-border bg-border sm:grid-cols-4">
          <Stat label="Total" value={formatMoney(invoice.total, currency)} />
          <Stat label="Paid" value={formatMoney(invoice.amountPaid, currency)} tone={money(invoice.amountPaid).greaterThan(0) ? "green" : undefined} />
          <Stat label="Balance due" value={isVoid ? "—" : formatMoney(balance, currency)} tone={open ? "red" : undefined} />
          <Stat label="Discounts" value={formatMoney(discountTotal, currency)} />
        </dl>
      </section>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-6">
          <Card className="overflow-hidden">
            <CardHeader className="pb-4">
              <CardTitle>Items</CardTitle>
            </CardHeader>
            <Table>
              <THead>
                <TR>
                  <TH>Description</TH>
                  <TH className="text-right">Qty</TH>
                  <TH className="text-right">Unit price</TH>
                  <TH className="text-right">Discount</TH>
                  <TH className="text-right">Amount</TH>
                </TR>
              </THead>
              <TBody>
                {invoice.items.map((item) => (
                  <TR key={item.id}>
                    <TD>
                      <span className="font-medium">{item.description}</span>
                      {item.toothNumbers.length > 0 && (
                        <Badge tone="blue" className="ml-2">
                          {formatTeeth(item.toothNumbers, notation)}
                        </Badge>
                      )}
                      {item.performedOn && <span className="block text-xs text-muted-foreground">Treatment of {formatDate(item.performedOn)}</span>}
                    </TD>
                    <TD className="text-right tabular-nums">{item.quantity}</TD>
                    <TD className="whitespace-nowrap text-right tabular-nums">{formatMoney(item.unitPrice, currency)}</TD>
                    <TD className="whitespace-nowrap text-right tabular-nums text-muted-foreground">
                      {money(item.discountAmount).greaterThan(0) ? (
                        <>
                          − {formatMoney(item.discountAmount, currency)}
                          {item.discountKind === "percent" && <span className="block text-xs">{money(item.discountValue).toString()}%</span>}
                        </>
                      ) : (
                        "—"
                      )}
                    </TD>
                    <TD className="whitespace-nowrap text-right font-medium tabular-nums">{formatMoney(item.lineTotal, currency)}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
            <CardContent className="border-t border-border pt-4">
              <dl className="ml-auto max-w-xs space-y-1.5 text-[13px]">
                <Row label="Subtotal" value={formatMoney(invoice.subtotal, currency)} />
                {money(invoice.itemDiscountTotal).greaterThan(0) && <Row label="Item discounts" value={`− ${formatMoney(invoice.itemDiscountTotal, currency)}`} />}
                {money(invoice.invoiceDiscountAmount).greaterThan(0) && (
                  <Row
                    label={`Invoice discount${invoice.invoiceDiscountKind === "percent" ? ` (${money(invoice.invoiceDiscountValue).toString()}%)` : ""}`}
                    value={`− ${formatMoney(invoice.invoiceDiscountAmount, currency)}`}
                  />
                )}
                <Row label="Total" value={formatMoney(invoice.total, currency)} strong />
                <Row label="Paid" value={formatMoney(invoice.amountPaid, currency)} />
                {!isVoid && <Row label="Balance due" value={formatMoney(balance, currency)} strong tone={open ? "red" : undefined} />}
              </dl>
              {invoice.notes && <p className="mt-4 whitespace-pre-line rounded-lg bg-subtle px-3 py-2 text-[13px] text-muted-foreground">{invoice.notes}</p>}
            </CardContent>
          </Card>

          {invoice.discounts.length > 0 && <DiscountRegister invoice={invoice} currency={currency} timeZone={tz} />}
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader className="pb-4">
              <CardTitle>Payments</CardTitle>
            </CardHeader>
            {invoice.payments.length === 0 ? (
              <CardContent className="pt-0">
                <p className="text-[13px] text-muted-foreground">No payments recorded yet.</p>
              </CardContent>
            ) : (
              <ul className="divide-y divide-border border-t border-border">
                {invoice.payments.map((p) => {
                  const voided = p.status === "void";
                  return (
                    <li key={p.id} className="px-5 py-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className={cn("font-semibold tabular-nums", voided && "text-muted-foreground line-through")}>{formatMoney(p.amount, currency)}</p>
                          <p className="text-xs text-muted-foreground">
                            {paymentMethodLabels[p.method]} · {formatDateTime(p.paidAt, tz)}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            <span className="font-mono">{p.receiptNumber}</span>
                            {p.reference ? ` · Ref ${p.reference}` : ""}
                            {p.receivedByName ? ` · ${p.receivedByName}` : ""}
                          </p>
                          {voided && (
                            <p className="mt-1 text-xs text-danger">
                              Voided {formatDateTime(p.voidedAt, tz)}
                              {p.voidedByName ? ` by ${p.voidedByName}` : ""}: {p.voidReason}
                            </p>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {voided ? (
                            <Badge>Void</Badge>
                          ) : (
                            <>
                              <Button variant="ghost" size="icon" className="size-7" asChild>
                                <a href={`/billing/invoices/${invoice.id}/receipts/${p.id}`} target="_blank" rel="noreferrer" title="Receipt PDF" aria-label={`Receipt ${p.receiptNumber} PDF`}>
                                  <Printer />
                                </a>
                              </Button>
                              {canVoidPayment && <VoidPaymentButton paymentId={p.id} label={`receipt ${p.receiptNumber}`} />}
                            </>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          {reminder && !invoice.patient.archived && (
            <Card>
              <CardHeader>
                <CardTitle>Payment reminder</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="rounded-lg bg-subtle px-3 py-2 text-[13px] leading-relaxed text-muted-foreground">{reminder}</p>
                <PaymentReminderButton
                  patientId={invoice.patientId}
                  invoiceId={invoice.id}
                  message={reminder}
                  chatUrl={`https://wa.me/${internationalNumber(invoice.patient.whatsapp ?? invoice.patient.phone)}?text=${encodeURIComponent(reminder)}`}
                />
                <p className="text-xs text-muted-foreground">Opens WhatsApp with this text; it is logged in the patient&apos;s messages. Edit the wording in Settings.</p>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardContent className="space-y-1.5 pt-5 text-xs text-muted-foreground">
              <p>
                Created {formatDateTime(invoice.createdAt, tz)}
                {invoice.createdByName ? ` by ${invoice.createdByName}` : ""}
              </p>
              {invoice.updatedAt.getTime() - invoice.createdAt.getTime() > 1000 && <p>Last changed {formatDateTime(invoice.updatedAt, tz)}</p>}
              <p>
                <Link href={`/patients/${invoice.patientId}?tab=timeline`} className="text-brand hover:underline">
                  Full history in the patient timeline
                </Link>
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function DiscountRegister({ invoice, currency, timeZone }: { invoice: InvoiceDetail; currency: string; timeZone: string }) {
  return (
    <Card className="overflow-hidden">
      <CardHeader className="pb-4">
        <div>
          <CardTitle>Discount approvals</CardTitle>
          <CardDescription>Every discount on this invoice, who authorised it and why. Replaced entries are kept for the record.</CardDescription>
        </div>
      </CardHeader>
      <Table>
        <THead>
          <TR>
            <TH>Applied to</TH>
            <TH className="text-right">Amount</TH>
            <TH>Reason</TH>
            <TH>Authorised by</TH>
          </TR>
        </THead>
        <TBody>
          {invoice.discounts.map((d) => {
            const replaced = !!d.supersededAt;
            return (
              <TR key={d.id} className={cn(replaced && "opacity-60")}>
                <TD>
                  <span className="font-medium">{d.description ?? (d.scope === "invoice" ? "Invoice discount" : "Item")}</span>
                  {replaced && <span className="block text-xs text-muted-foreground">{invoice.status === "void" ? "Invoice voided" : "Replaced by a correction"}</span>}
                </TD>
                <TD className="whitespace-nowrap text-right tabular-nums">
                  {formatMoney(d.amount, currency)}
                  {d.kind === "percent" && <span className="block text-xs text-muted-foreground">{money(d.value).toString()}%</span>}
                </TD>
                <TD className="text-muted-foreground">{d.reason}</TD>
                <TD>
                  <span className="whitespace-nowrap">{d.authorizedByName}</span>
                  <span className="block text-xs text-muted-foreground">
                    Recorded {formatDateTime(d.createdAt, timeZone)}
                    {d.createdByName && ` by ${d.createdByName}`}
                  </span>
                </TD>
              </TR>
            );
          })}
        </TBody>
      </Table>
    </Card>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "green" | "red" }) {
  return (
    <div className="bg-card px-5 py-4">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn("mt-1 truncate text-[15px] font-semibold tabular-nums", tone === "green" && "text-success", tone === "red" && "text-danger")}>{value}</dd>
    </div>
  );
}

function Row({ label, value, strong, tone }: { label: string; value: string; strong?: boolean; tone?: "red" }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={cn("tabular-nums", strong && "font-semibold", tone === "red" && "text-danger")}>{value}</dd>
    </div>
  );
}
