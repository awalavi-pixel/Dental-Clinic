import "server-only";
import { Document, Page, Path, StyleSheet, Svg, Text, View } from "@react-pdf/renderer";
import { TOOTH_PATH } from "@/components/brand";
import type { InvoiceDetail } from "../services/billing-reads";
import type { ClinicSettings } from "../services/settings";
import { formatDate, formatDateTime } from "@/lib/dates";
import { formatMoney, money, sum } from "@/lib/money";
import { invoiceStatusMeta, paymentMethodLabels } from "@/lib/labels";
import { formatTeeth, type ToothNotation } from "@/lib/teeth";

/**
 * Printable invoice and receipt. They use the PDF standard fonts (Helvetica), so text is kept to
 * Latin characters: hyphens instead of minus signs, no arrows. Separators are joined with single
 * spaces: react-pdf treats a run of spaces as part of the word before it and hyphenates there.
 */

const SEPARATOR = " | ";

const NAVY = "#14283F";
const BLUE = "#3979B9";
const TEXT = "#202938";
const MUTED = "#64748B";
const LINE = "#E2E8F0";
const DANGER = "#B42318";

const s = StyleSheet.create({
  page: { paddingTop: 36, paddingBottom: 56, paddingHorizontal: 40, fontFamily: "Helvetica", fontSize: 9.5, color: TEXT, lineHeight: 1.35 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" },
  brand: { flexDirection: "row", alignItems: "center", gap: 8 },
  // The page's lineHeight is inherited as an absolute size, so larger text sets its own.
  clinicName: { fontFamily: "Helvetica-Bold", fontSize: 15, lineHeight: 1.2, color: NAVY, letterSpacing: 0.6 },
  tagline: { fontSize: 8.5, color: MUTED, marginTop: 1 },
  docTitle: { fontFamily: "Helvetica-Bold", fontSize: 18, lineHeight: 1.2, color: NAVY, letterSpacing: 2, textAlign: "right" },
  docNumber: { fontSize: 10, textAlign: "right", marginTop: 2 },
  contact: { fontSize: 8.5, color: MUTED, marginTop: 10, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: LINE },
  columns: { flexDirection: "row", gap: 24, marginTop: 14 },
  column: { flex: 1 },
  label: { fontSize: 7.5, color: MUTED, textTransform: "uppercase", letterSpacing: 0.8, marginBottom: 3 },
  strong: { fontFamily: "Helvetica-Bold" },
  detailRow: { flexDirection: "row", justifyContent: "space-between", marginBottom: 1.5 },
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
  section: { marginTop: 18 },
  note: { marginTop: 4, padding: 8, backgroundColor: "#F8FAFC", borderRadius: 3, fontSize: 8.5, color: MUTED },
  banner: { marginTop: 12, padding: 8, borderWidth: 1, borderColor: DANGER, color: DANGER, borderRadius: 3, fontFamily: "Helvetica-Bold", textAlign: "center" },
  footer: { position: "absolute", bottom: 24, left: 40, right: 40, flexDirection: "row", justifyContent: "space-between", fontSize: 7.5, color: MUTED, borderTopWidth: 1, borderTopColor: LINE, paddingTop: 6 },
  amountBox: { marginTop: 16, padding: 14, backgroundColor: "#F1F5F9", borderRadius: 4, alignItems: "center" },
  amount: { fontFamily: "Helvetica-Bold", fontSize: 22, lineHeight: 1.25, color: NAVY, marginVertical: 2 },
});

function Letterhead({ settings, title, number, status }: { settings: ClinicSettings; title: string; number: string; status?: string }) {
  const contact = [settings.address, settings.city, settings.phone, settings.email].filter(Boolean).join(SEPARATOR);
  return (
    <View>
      <View style={s.header}>
        <View style={s.brand}>
          <Svg width={30} height={30} viewBox="0 0 24 24">
            <Path d={TOOTH_PATH} stroke={BLUE} strokeWidth={1.6} strokeLinejoin="round" fill="none" />
          </Svg>
          <View>
            <Text style={s.clinicName}>{settings.name}</Text>
            {settings.tagline && <Text style={s.tagline}>{settings.tagline}</Text>}
          </View>
        </View>
        <View>
          <Text style={s.docTitle}>{title}</Text>
          <Text style={s.docNumber}>{number}</Text>
          {status && <Text style={{ ...s.docNumber, fontFamily: "Helvetica-Bold", color: status === "VOID" || status === "UNPAID" ? DANGER : BLUE }}>{status}</Text>}
        </View>
      </View>
      <Text style={s.contact}>{contact}</Text>
    </View>
  );
}

function Footer({ settings }: { settings: ClinicSettings }) {
  return (
    <View style={s.footer} fixed>
      <Text>{settings.invoiceFooter ?? `${settings.name} - ${settings.phone}`}</Text>
      <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
    </View>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.detailRow}>
      <Text style={{ color: MUTED }}>{label}</Text>
      <Text>{value}</Text>
    </View>
  );
}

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
    <View style={s.column}>
      <Text style={s.label}>Billed to</Text>
      <Text style={s.strong}>{p.fullName}</Text>
      <Text>Patient ID {p.patientCode}</Text>
      <Text>{p.phone}</Text>
      {(p.address || p.city) && <Text style={{ color: MUTED }}>{[p.address, p.city].filter(Boolean).join(", ")}</Text>}
    </View>
  );
}

export function InvoiceDocument({ invoice, settings }: { invoice: InvoiceDetail; settings: ClinicSettings }) {
  const currency = settings.currency;
  const notation = settings.toothNumbering as ToothNotation;
  const fm = (v: string) => formatMoney(v, currency);
  const isVoid = invoice.status === "void";
  const payments = invoice.payments.filter((p) => p.status === "completed");
  const status = isVoid ? "VOID" : invoiceStatusMeta[invoice.status].label.toUpperCase();
  return (
    <Document title={`${invoice.invoiceNumber} - ${settings.name}`} author={settings.name} creator={settings.name} producer={settings.name}>
      <Page size="A4" style={s.page}>
        <Letterhead settings={settings} title="INVOICE" number={invoice.invoiceNumber} status={status} />
        {isVoid && <Text style={s.banner}>VOID - {invoice.voidReason}</Text>}

        <View style={s.columns}>
          <PatientBlock invoice={invoice} />
          <View style={s.column}>
            <Text style={s.label}>Invoice details</Text>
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
          <View style={s.section} wrap={false}>
            <Text style={s.label}>Payments received</Text>
            {payments.map((p) => (
              <View key={p.id} style={s.detailRow}>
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
          <View style={s.section} wrap={false}>
            <Text style={s.label}>Notes</Text>
            <Text style={s.note}>{invoice.notes}</Text>
          </View>
        )}
        {settings.invoiceTerms && (
          <View style={s.section} wrap={false}>
            <Text style={s.label}>Terms</Text>
            <Text style={{ fontSize: 8.5, color: MUTED }}>{settings.invoiceTerms}</Text>
          </View>
        )}
        <Footer settings={settings} />
      </Page>
    </Document>
  );
}

export function ReceiptDocument({ invoice, paymentId, settings }: { invoice: InvoiceDetail; paymentId: string; settings: ClinicSettings }) {
  const currency = settings.currency;
  const fm = (v: string) => formatMoney(v, currency);
  const index = invoice.payments.findIndex((p) => p.id === paymentId);
  const payment = invoice.payments[index];
  // Paid to date as of this receipt: this payment and the valid ones recorded before it.
  const paidToDate = sum(invoice.payments.slice(0, index + 1).filter((p) => p.status === "completed").map((p) => p.amount));
  const balanceAfter = money(invoice.total).minus(paidToDate);
  return (
    <Document title={`${payment.receiptNumber} - ${settings.name}`} author={settings.name} creator={settings.name} producer={settings.name}>
      <Page size="A5" style={{ ...s.page, paddingHorizontal: 32 }}>
        <Letterhead settings={settings} title="RECEIPT" number={payment.receiptNumber} status={payment.status === "void" ? "VOID" : undefined} />
        {payment.status === "void" && <Text style={s.banner}>VOID - {payment.voidReason}</Text>}

        <View style={s.amountBox}>
          <Text style={{ color: MUTED, fontSize: 8.5 }}>Amount received</Text>
          <Text style={s.amount}>{fm(payment.amount)}</Text>
          <Text style={{ color: MUTED, fontSize: 8.5 }}>
            by {paymentMethodLabels[payment.method]}
            {payment.reference ? ` (Ref ${payment.reference})` : ""}
          </Text>
        </View>

        <View style={s.columns}>
          <PatientBlock invoice={invoice} />
        </View>

        <View style={s.section}>
          <Text style={s.label}>Payment details</Text>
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
        {payment.notes && <Text style={s.note}>{payment.notes}</Text>}

        <Text style={{ marginTop: 22, textAlign: "center", color: MUTED, fontSize: 8.5 }}>Thank you. Please keep this receipt for your records.</Text>
        <Footer settings={settings} />
      </Page>
    </Document>
  );
}
