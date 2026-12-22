import "server-only";
import { Document, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { InvoiceDetail } from "../services/billing-reads";
import type { DocumentSettings } from "../services/settings";
import { formatDate, formatDateTime } from "@/lib/dates";
import { formatMoney, money, sum } from "@/lib/money";
import { invoiceStatusMeta, paymentMethodLabels } from "@/lib/labels";
import { formatTeeth, type ToothNotation } from "@/lib/teeth";
import { base, BLUE, DANGER, Detail, DocumentPage, LINE, Letterhead, MUTED, NAVY, SEPARATOR } from "./common";

/** Printable invoice (A4) and payment receipt (A5). */

const s = StyleSheet.create({
  table: { marginTop: 18 },
  th: { flexDirection: "row", backgroundColor: "#F1F5F9", paddingVertical: 5, paddingHorizontal: 6, fontFamily: "Helvetica-Bold", fontSize: 8, color: MUTED },
  tr: { flexDirection: "row", paddingVertical: 6, paddingHorizontal: 6, borderBottomWidth: 1, borderBottomColor: LINE },
  cDesc: { flex: 1, paddingRight: 8 },
  cQty: { width: 34, textAlign: "right" },
  cMoney: { width: 76, textAlign: "right" },
  sub: { fontSize: 8, color: MUTED, marginTop: 1 },
  totals: { marginTop: 10, marginLeft: "auto", width: 230 },
  totalRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 2 },
  grandTotal: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 5, marginTop: 3, borderTopWidth: 1, borderTopColor: NAVY, fontFamily: "Helvetica-Bold", fontSize: 11 },
  amountBox: { marginTop: 16, padding: 14, backgroundColor: "#F1F5F9", borderRadius: 4, alignItems: "center" },
  amount: { fontFamily: "Helvetica-Bold", fontSize: 22, lineHeight: 1.25, color: NAVY, marginVertical: 2 },
});

const footerText = (settings: DocumentSettings) => settings.invoiceFooter ?? `${settings.name} - ${settings.phone}`;

function TotalRow({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <View style={s.totalRow}>
      <Text style={{ color: MUTED }}>{label}</Text>
      <Text style={color ? { color, fontFamily: "Helvetica-Bold" } : undefined}>{value}</Text>
    </View>
  );
}

function PatientBlock({ invoice }: { invoice: InvoiceDetail }) {
  const p = invoice.patient;
  return (
    <View style={base.column}>
      <Text style={base.label}>Billed to</Text>
      <Text style={base.strong}>{p.fullName}</Text>
      <Text>Patient ID {p.patientCode}</Text>
      <Text>{p.phone}</Text>
      {(p.address || p.city) && <Text style={{ color: MUTED }}>{[p.address, p.city].filter(Boolean).join(", ")}</Text>}
    </View>
  );
}

export function InvoiceDocument({ invoice, settings }: { invoice: InvoiceDetail; settings: DocumentSettings }) {
  const currency = settings.currency;
  const notation = settings.toothNumbering as ToothNotation;
  const fm = (v: string) => formatMoney(v, currency);
  const isVoid = invoice.status === "void";
  const payments = invoice.payments.filter((p) => p.status === "completed");
  const status = isVoid ? "VOID" : invoiceStatusMeta[invoice.status].label.toUpperCase();
  return (
    <Document title={`${invoice.invoiceNumber} - ${settings.name}`} author={settings.name} creator={settings.name} producer={settings.name}>
      <DocumentPage size="A4" footer={footerText(settings)}>
        <Letterhead settings={settings} title="INVOICE" number={invoice.invoiceNumber} status={status} statusTone={isVoid || invoice.status === "unpaid" ? "red" : "blue"} />
        {isVoid && <Text style={base.banner}>VOID - {invoice.voidReason}</Text>}

        <View style={base.columns}>
          <PatientBlock invoice={invoice} />
          <View style={base.column}>
            <Text style={base.label}>Invoice details</Text>
            <Detail label="Invoice date" value={formatDate(invoice.issueDate, "long")} />
            <Detail label="Due date" value={invoice.dueDate ? formatDate(invoice.dueDate, "long") : "On receipt"} />
            {invoice.dentistName && <Detail label="Dentist" value={invoice.dentistName} />}
            {invoice.visitDate && <Detail label="Visit" value={formatDate(invoice.visitDate, "long")} />}
          </View>
        </View>

        <View style={s.table}>
          <View style={s.th} fixed>
            <Text style={s.cDesc}>Description</Text>
            <Text style={s.cQty}>Qty</Text>
            <Text style={s.cMoney}>Unit price</Text>
            <Text style={s.cMoney}>Discount</Text>
            <Text style={s.cMoney}>Amount</Text>
          </View>
          {invoice.items.map((item) => (
            <View key={item.id} style={s.tr} wrap={false}>
              <View style={s.cDesc}>
                <Text>{item.description}</Text>
                {item.toothNumbers.length > 0 && <Text style={s.sub}>Tooth {formatTeeth(item.toothNumbers, notation)}</Text>}
              </View>
              <Text style={s.cQty}>{item.quantity}</Text>
              <Text style={s.cMoney}>{fm(item.unitPrice)}</Text>
              <Text style={s.cMoney}>
                {money(item.discountAmount).greaterThan(0) ? `-${fm(item.discountAmount)}${item.discountKind === "percent" ? ` (${money(item.discountValue).toString()}%)` : ""}` : "-"}
              </Text>
              <Text style={s.cMoney}>{fm(item.lineTotal)}</Text>
            </View>
          ))}
        </View>

        <View style={s.totals} wrap={false}>
          <TotalRow label="Subtotal" value={fm(invoice.subtotal)} />
          {money(invoice.itemDiscountTotal).greaterThan(0) && <TotalRow label="Item discounts" value={`-${fm(invoice.itemDiscountTotal)}`} />}
          {money(invoice.invoiceDiscountAmount).greaterThan(0) && (
            <TotalRow
              label={`Invoice discount${invoice.invoiceDiscountKind === "percent" ? ` (${money(invoice.invoiceDiscountValue).toString()}%)` : ""}`}
              value={`-${fm(invoice.invoiceDiscountAmount)}`}
            />
          )}
          <View style={s.grandTotal}>
            <Text>Total</Text>
            <Text>{fm(invoice.total)}</Text>
          </View>
          <TotalRow label="Paid" value={fm(invoice.amountPaid)} />
          {!isVoid && <TotalRow label="Balance due" value={fm(invoice.balance)} color={money(invoice.balance).greaterThan(0) ? DANGER : BLUE} />}
        </View>

        {payments.length > 0 && (
          <View style={base.section} wrap={false}>
            <Text style={base.label}>Payments received</Text>
            {payments.map((p) => (
              <View key={p.id} style={base.detailRow}>
                <Text>
                  {[p.receiptNumber, formatDateTime(p.paidAt, settings.timezone), paymentMethodLabels[p.method], p.reference && `Ref ${p.reference}`]
                    .filter(Boolean)
                    .join(SEPARATOR)}
                </Text>
                <Text>{fm(p.amount)}</Text>
              </View>
            ))}
          </View>
        )}

        {invoice.notes && (
          <View style={base.section} wrap={false}>
            <Text style={base.label}>Notes</Text>
            <Text style={base.note}>{invoice.notes}</Text>
          </View>
        )}
        {settings.invoiceTerms && (
          <View style={base.section} wrap={false}>
            <Text style={base.label}>Terms</Text>
            <Text style={{ fontSize: 8.5, color: MUTED }}>{settings.invoiceTerms}</Text>
          </View>
        )}
      </DocumentPage>
    </Document>
  );
}

export function ReceiptDocument({ invoice, paymentId, settings }: { invoice: InvoiceDetail; paymentId: string; settings: DocumentSettings }) {
  const currency = settings.currency;
  const fm = (v: string) => formatMoney(v, currency);
  const index = invoice.payments.findIndex((p) => p.id === paymentId);
  const payment = invoice.payments[index];
  // Paid to date as of this receipt: this payment and the valid ones recorded before it.
  const paidToDate = sum(invoice.payments.slice(0, index + 1).filter((p) => p.status === "completed").map((p) => p.amount));
  const balanceAfter = money(invoice.total).minus(paidToDate);
  return (
    <Document title={`${payment.receiptNumber} - ${settings.name}`} author={settings.name} creator={settings.name} producer={settings.name}>
      <DocumentPage size="A5" footer={footerText(settings)}>
        <Letterhead settings={settings} title="RECEIPT" number={payment.receiptNumber} status={payment.status === "void" ? "VOID" : undefined} statusTone="red" compact />
        {payment.status === "void" && <Text style={base.banner}>VOID - {payment.voidReason}</Text>}

        <View style={s.amountBox}>
          <Text style={{ color: MUTED, fontSize: 8.5 }}>Amount received</Text>
          <Text style={s.amount}>{fm(payment.amount)}</Text>
          <Text style={{ color: MUTED, fontSize: 8.5 }}>
            by {paymentMethodLabels[payment.method]}
            {payment.reference ? ` (Ref ${payment.reference})` : ""}
          </Text>
        </View>

        <View style={base.columns}>
          <PatientBlock invoice={invoice} />
        </View>

        <View style={base.section}>
          <Text style={base.label}>Payment details</Text>
          <Detail label="Received on" value={formatDateTime(payment.paidAt, settings.timezone)} />
          <Detail label="Against invoice" value={`${invoice.invoiceNumber} (${formatDate(invoice.issueDate)})`} />
          <Detail label="Invoice total" value={fm(invoice.total)} />
          {payment.status === "completed" && (
            <>
              <Detail label="Paid to date" value={fm(paidToDate.toString())} />
              <Detail label="Balance after this payment" value={fm(balanceAfter.toString())} />
            </>
          )}
          {payment.receivedByName && <Detail label="Received by" value={payment.receivedByName} />}
        </View>
        {payment.notes && <Text style={base.note}>{payment.notes}</Text>}

        <Text style={{ marginTop: 22, textAlign: "center", color: MUTED, fontSize: 8.5 }}>Thank you. Please keep this receipt for your records.</Text>
      </DocumentPage>
    </Document>
  );
}
