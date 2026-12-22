import "server-only";
import { Document, StyleSheet, Text, View } from "@react-pdf/renderer";
import { formatDateTime } from "@/lib/dates";
import { formatCell, formatRow, isNumericColumn, type ColumnKind, type ReportTable } from "@/lib/reports";
import type { ExportedReport } from "../services/reports";
import type { DocumentSettings } from "../services/settings";
import { base, DocumentPage, LINE, Letterhead, MUTED, NAVY } from "./common";

/** A printable report: the clinic's letterhead, then every table of the report (A4). */

const s = StyleSheet.create({
  meta: { marginTop: 10, fontSize: 8.5, color: MUTED },
  section: { marginTop: 16 },
  title: { fontFamily: "Helvetica-Bold", fontSize: 11, lineHeight: 1.3, color: NAVY },
  note: { fontSize: 8, color: MUTED, marginTop: 1 },
  header: { flexDirection: "row", marginTop: 5, backgroundColor: "#F1F5F9", paddingVertical: 4, paddingHorizontal: 6, fontFamily: "Helvetica-Bold", fontSize: 7.5, color: MUTED },
  row: { flexDirection: "row", paddingVertical: 3.5, paddingHorizontal: 6, borderBottomWidth: 0.75, borderBottomColor: LINE, fontSize: 8.5 },
  total: { flexDirection: "row", paddingVertical: 4, paddingHorizontal: 6, fontFamily: "Helvetica-Bold", fontSize: 8.5 },
  first: { flex: 1, paddingRight: 8 },
  empty: { fontSize: 8.5, color: MUTED, paddingVertical: 5, paddingHorizontal: 6 },
});

const WIDTHS: Record<ColumnKind, number> = { text: 100, money: 66, count: 52, decimal: 52, percent: 44, quantity: 52, date: 60, datetime: 90 };

/** The PDF's standard fonts have no minus sign, so negative amounts use a hyphen. */
const printable = (text: string) => text.replace(/−/g, "-");

function TableSection({ table, currency }: { table: ReportTable; currency: string }) {
  const columnStyle = (i: number) => ({ width: WIDTHS[table.columns[i].kind], textAlign: isNumericColumn(table, i) ? ("right" as const) : ("left" as const), paddingLeft: 4 });
  const cells = (texts: string[]) =>
    texts.map((text, i) => (
      <Text key={i} style={i === 0 ? s.first : columnStyle(i)}>
        {printable(text)}
      </Text>
    ));
  return (
    <>
      {/* Moves to the next page unless the headings and two rows fit below it. */}
      <View style={s.section} wrap={false} minPresenceAhead={60}>
        <Text style={s.title}>{table.title}</Text>
        {table.note && <Text style={s.note}>{printable(table.note)}</Text>}
      </View>
      <View>
        {/* `fixed` repeats the headings on every page the table continues on. */}
        <View style={s.header} fixed>
          {cells(table.columns.map((c) => c.label))}
        </View>
        {table.rows.length === 0 && <Text style={s.empty}>Nothing in this period.</Text>}
        {table.rows.map((row, i) => (
          <View key={i} style={s.row} wrap={false}>
            {cells(formatRow(table, row, currency))}
          </View>
        ))}
        {table.total && table.rows.length > 0 && (
          <View style={s.total} wrap={false}>
            {cells(table.total.map((c, i) => formatCell(c, table.columns[i].kind)))}
          </View>
        )}
      </View>
    </>
  );
}

export function ReportDocument({ report, settings, preparedBy, preparedAt }: { report: ExportedReport; settings: DocumentSettings; preparedBy: string; preparedAt: Date }) {
  return (
    <Document title={`${report.title}, ${report.period} - ${settings.name}`} author={settings.name} creator={settings.name} producer={settings.name}>
      <DocumentPage size="A4" footer={`${settings.name} - ${report.title}, ${report.period}`}>
        <Letterhead settings={settings} title={report.title.toUpperCase()} number={report.period} compact />
        <Text style={s.meta}>
          Amounts in {settings.currency}. Prepared by {preparedBy} on {formatDateTime(preparedAt, settings.timezone)}.
        </Text>
        {report.tables.map((table) => (
          <TableSection key={table.title} table={table} currency={settings.currency} />
        ))}
        <Text style={[base.note, { marginTop: 18 }]}>Confidential: contains financial or patient information of the clinic.</Text>
      </DocumentPage>
    </Document>
  );
}
