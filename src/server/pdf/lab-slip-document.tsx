import "server-only";
import { Document, StyleSheet, View } from "@react-pdf/renderer";
import type { LabOrderDetail } from "../services/lab";
import type { DocumentSettings } from "../services/settings";
import { ageOn, formatDate } from "@/lib/dates";
import { genderLabels } from "@/lib/labels";
import { formatTeeth, sortTeeth, toothName, type ToothNotation } from "@/lib/teeth";
import { base, BOLD, Detail, DocumentPage, LINE, Letterhead, MUTED, NAVY, SEPARATOR, Text, Written } from "./common";

/** The slip that goes to the laboratory with the impression (A5). It names the patient by their ID only: the laboratory does not need to know who they are. */

const s = StyleSheet.create({
  work: { marginTop: 14, paddingVertical: 10, borderTopWidth: 1, borderBottomWidth: 1, borderColor: LINE },
  workName: { fontFamily: BOLD, fontSize: 14, lineHeight: 1.3, color: NAVY },
  facts: { flexDirection: "row", gap: 24, marginTop: 8 },
  fact: { fontFamily: BOLD, fontSize: 12, lineHeight: 1.3 },
  section: { marginTop: 12 },
  signature: { marginTop: 32, marginLeft: "auto", width: 170, alignItems: "center" },
  signatureLine: { alignSelf: "stretch", borderTopWidth: 1, borderTopColor: "#94A3B8", marginBottom: 4 },
});

export function LabSlipDocument({ order, settings }: { order: LabOrderDetail; settings: DocumentSettings }) {
  const p = order.patient;
  const notation = settings.toothNumbering as ToothNotation;
  const ageSex = [p.dateOfBirth ? `${ageOn(p.dateOfBirth, order.sentOn)} yrs` : null, p.gender ? genderLabels[p.gender] : null].filter(Boolean).join(SEPARATOR);
  const cancelled = !!order.cancelledAt;
  return (
    <Document title={`Lab order ${p.patientCode} - ${settings.name}`} author={settings.name} creator={settings.name} producer={settings.name}>
      <DocumentPage size="A5" footer={`${settings.name} - ${settings.phone}`}>
        <Letterhead settings={settings} title="LAB ORDER" number={p.patientCode} status={cancelled ? "CANCELLED" : undefined} statusTone="red" compact />
        {cancelled && <Text style={base.banner}>CANCELLED - {order.cancelReason}</Text>}

        <View style={base.columns}>
          <View style={base.column}>
            <Text style={base.label}>Laboratory</Text>
            <Text style={base.strong}>{order.laboratory}</Text>
            {order.laboratoryContact && <Text>{order.laboratoryContact}</Text>}
            {order.laboratoryPhone && <Text>{order.laboratoryPhone}</Text>}
          </View>
          <View style={base.column}>
            <Text style={base.label}>Details</Text>
            <Detail label="Patient ID" value={p.patientCode} />
            {ageSex && <Detail label="Patient" value={ageSex} />}
            <Detail label="Sent" value={formatDate(order.sentOn, "day")} />
            <Detail label="Needed back" value={formatDate(order.dueOn, "day")} />
          </View>
        </View>

        <View style={s.work} wrap={false}>
          <Text style={s.workName}>{order.work}</Text>
          {(order.toothNumbers.length > 0 || order.shade) && (
            <View style={s.facts}>
              {order.toothNumbers.length > 0 && (
                <View style={{ flex: 1 }}>
                  {/* 14 is another tooth in each system, so the slip says which one it uses. */}
                  <Text style={base.label}>Teeth ({notation})</Text>
                  <Text style={s.fact}>{formatTeeth(order.toothNumbers, notation)}</Text>
                  {order.toothNumbers.length <= 4 && <Text style={{ color: MUTED }}>{sortTeeth(order.toothNumbers).map(toothName).join("; ")}</Text>}
                </View>
              )}
              {order.shade && (
                <View style={{ width: 110 }}>
                  <Text style={base.label}>Shade</Text>
                  <Text style={s.fact}>{order.shade}</Text>
                </View>
              )}
            </View>
          )}
        </View>

        {order.instructions && (
          <View style={s.section}>
            <Text style={base.label}>Instructions</Text>
            <Written>{order.instructions}</Written>
          </View>
        )}

        {!cancelled && (
          <View style={s.signature} wrap={false}>
            <View style={s.signatureLine} />
            <Text style={base.strong}>{order.dentistName}</Text>
            {order.dentistQualification && <Text style={{ color: MUTED }}>{order.dentistQualification}</Text>}
            {order.dentistRegistration && <Text style={{ color: MUTED }}>Reg. No. {order.dentistRegistration}</Text>}
          </View>
        )}
      </DocumentPage>
    </Document>
  );
}
