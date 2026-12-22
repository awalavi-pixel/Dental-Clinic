import "server-only";
import { Document, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { PrescriptionDetail } from "../services/prescriptions";
import type { DocumentSettings } from "../services/settings";
import { ageOn, formatDate } from "@/lib/dates";
import { genderLabels } from "@/lib/labels";
import { base, DANGER, Detail, DocumentPage, LINE, Letterhead, MUTED, NAVY, SEPARATOR } from "./common";

/** Printable prescription (A5). */

const s = StyleSheet.create({
  alert: { marginTop: 12, paddingVertical: 6, paddingHorizontal: 8, borderLeftWidth: 2, borderLeftColor: DANGER, backgroundColor: "#FEF3F2", fontSize: 9 },
  section: { marginTop: 12 },
  rx: { fontFamily: "Times-BoldItalic", fontSize: 20, lineHeight: 1.2, color: NAVY, marginTop: 12 },
  item: { flexDirection: "row", paddingVertical: 4, borderBottomWidth: 1, borderBottomColor: LINE },
  itemNumber: { width: 16, fontFamily: "Helvetica-Bold", color: MUTED },
  medicine: { fontFamily: "Helvetica-Bold", fontSize: 10.5, lineHeight: 1.3 },
  directions: { marginTop: 1 },
  instructions: { color: MUTED },
  signature: { marginTop: 28, marginLeft: "auto", width: 170, alignItems: "center" },
  signatureLine: { alignSelf: "stretch", borderTopWidth: 1, borderTopColor: "#94A3B8", marginBottom: 4 },
});

export function PrescriptionDocument({ prescription, settings }: { prescription: PrescriptionDetail; settings: DocumentSettings }) {
  const p = prescription.patient;
  const cancelled = !!prescription.deletedAt;
  const ageSex = [p.dateOfBirth ? `${ageOn(p.dateOfBirth, prescription.issuedOn)} yrs` : null, p.gender ? genderLabels[p.gender] : null].filter(Boolean).join(SEPARATOR);
  const d = prescription.dentist;
  return (
    <Document title={`${prescription.rxNumber} - ${settings.name}`} author={settings.name} creator={settings.name} producer={settings.name}>
      <DocumentPage size="A5" footer={settings.prescriptionFooter ?? `${settings.name} - ${settings.phone}`}>
        <Letterhead settings={settings} title="PRESCRIPTION" number={prescription.rxNumber} status={cancelled ? "CANCELLED" : undefined} statusTone="red" compact />
        {cancelled && <Text style={base.banner}>CANCELLED - {prescription.deleteReason}</Text>}

        <View style={base.columns}>
          <View style={base.column}>
            <Text style={base.label}>Patient</Text>
            <Text style={base.strong}>{p.fullName}</Text>
            <Text>Patient ID {p.patientCode}</Text>
            {ageSex && <Text>{ageSex}</Text>}
          </View>
          <View style={base.column}>
            <Text style={base.label}>Details</Text>
            <Detail label="Date" value={formatDate(prescription.issuedOn, "long")} />
            <Detail label="Dentist" value={d.fullName} />
          </View>
        </View>

        {p.allergies && (
          <Text style={s.alert}>
            <Text style={base.strong}>Allergies: </Text>
            {p.allergies}
          </Text>
        )}

        {prescription.diagnosis && (
          <View style={s.section} wrap={false}>
            <Text style={base.label}>Diagnosis</Text>
            <Text>{prescription.diagnosis}</Text>
          </View>
        )}

        {prescription.items.length > 0 && (
          <View>
            <Text style={s.rx}>Rx</Text>
            {prescription.items.map((item, i) => {
              const directions = [item.dosage, item.frequency, item.duration && `for ${item.duration}`].filter(Boolean).join(SEPARATOR);
              return (
                <View key={item.id} style={s.item} wrap={false}>
                  <Text style={s.itemNumber}>{i + 1}.</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={s.medicine}>{item.medicine}</Text>
                    {(directions || item.instructions) && (
                      <Text style={s.directions}>
                        {directions}
                        {item.instructions && (
                          <Text style={s.instructions}>
                            {directions && SEPARATOR}
                            {item.instructions}
                          </Text>
                        )}
                      </Text>
                    )}
                  </View>
                </View>
              );
            })}
          </View>
        )}

        {/* The signature stays with the advice so it never sits alone on a page; a cancelled prescription is not signed. */}
        <View wrap={false}>
          {prescription.advice && (
            <View style={s.section}>
              <Text style={base.label}>Advice</Text>
              <Text>{prescription.advice}</Text>
            </View>
          )}
          {!cancelled && (
            <View style={s.signature}>
              <View style={s.signatureLine} />
              <Text style={base.strong}>{d.fullName}</Text>
              {d.qualification && <Text style={{ color: MUTED }}>{d.qualification}</Text>}
              {d.registrationNumber && <Text style={{ color: MUTED }}>Reg. No. {d.registrationNumber}</Text>}
            </View>
          )}
        </View>
      </DocumentPage>
    </Document>
  );
}
