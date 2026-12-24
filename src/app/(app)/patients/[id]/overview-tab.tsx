import Link from "@/components/link";
import { HeartPulse, Pencil, Pin } from "lucide-react";
import { can, type CurrentUser } from "@/server/auth";
import { listPatientLabOrders } from "@/server/services/lab";
import { listNotes, type PatientRecord } from "@/server/services/patients";
import type { ClinicSettings } from "@/server/services/settings";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDate, formatDateTime } from "@/lib/dates";
import { genderLabels, patientCategoryLabels, registrationSourceLabels } from "@/lib/labels";
import { internationalNumber } from "@/lib/utils";
import { LabCard } from "./lab-card";

export async function OverviewTab({ patient, user, settings }: { patient: PatientRecord; user: CurrentUser; settings: ClinicSettings }) {
  const [notes, labOrders] = await Promise.all([listNotes(patient.id), can(user, "lab.manage") ? listPatientLabOrders(patient.id) : []]);
  const pinned = notes.filter((n) => n.pinned);
  const medical = patient.medical;
  const showMedical = can(user, "medical.view");

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_1fr]">
      <Card>
        <CardHeader>
          <CardTitle>Personal details</CardTitle>
        </CardHeader>
        <CardContent>
          <Details
            rows={[
              ["Full name", patient.fullName],
              ["Gender", patient.gender ? genderLabels[patient.gender] : null],
              ["Date of birth", patient.dateOfBirth ? (patient.dobEstimated ? `About ${formatDate(patient.dateOfBirth, "month")} (estimated from age)` : formatDate(patient.dateOfBirth, "long")) : null],
              ["Phone", <a key="p" href={`tel:${patient.phone}`} className="hover:text-brand">{patient.phone}</a>],
              [
                "WhatsApp",
                patient.whatsapp ? (
                  <a key="w" href={`https://wa.me/${internationalNumber(patient.whatsapp)}`} target="_blank" rel="noreferrer" className="hover:text-brand">
                    {patient.whatsapp}
                  </a>
                ) : null,
              ],
              ["Email", patient.email ? <a key="e" href={`mailto:${patient.email}`} className="hover:text-brand">{patient.email}</a> : null],
              ["CNIC", patient.cnic],
              ["Address", [patient.address, patient.city].filter(Boolean).join(", ") || null],
              ["Guardian", patient.guardianName],
              [
                "Emergency contact",
                patient.emergencyContactName || patient.emergencyContactPhone
                  ? [patient.emergencyContactName, patient.emergencyContactRelation && `(${patient.emergencyContactRelation})`, patient.emergencyContactPhone].filter(Boolean).join(" ")
                  : null,
              ],
            ]}
          />
        </CardContent>
      </Card>

      <div className="space-y-6">
        {labOrders.length > 0 && <LabCard patientId={patient.id} orders={labOrders} settings={settings} active={!patient.deletedAt} />}
        {showMedical && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <HeartPulse className="size-4 text-danger" /> Medical history
              </CardTitle>
              {can(user, "patients.edit") && !patient.deletedAt && (
                <Button variant="ghost" size="xs" asChild>
                  <Link href={`/patients/${patient.id}/edit#medical`}>
                    <Pencil /> Update
                  </Link>
                </Button>
              )}
            </CardHeader>
            <CardContent>
              {medical ? (
                <div className="space-y-4">
                  <div>
                    <p className="mb-1.5 text-xs text-muted-foreground">Conditions</p>
                    {medical.conditions.length ? (
                      <div className="flex flex-wrap gap-1.5">
                        {medical.conditions.map((c) => (
                          <Badge key={c} tone="red">
                            {c}
                          </Badge>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[13px]">None reported</p>
                    )}
                  </div>
                  <Details
                    rows={[
                      ["Allergies", medical.allergies],
                      ["Current medications", medical.currentMedications],
                      ["Previous dental work", medical.previousDentalProcedures],
                      ["Blood group", medical.bloodGroup],
                      ["Medical alerts", medical.medicalAlerts],
                      ["Special precautions", medical.specialPrecautions],
                      ["Other history", medical.notes],
                    ]}
                  />
                  <p className="text-xs text-muted-foreground">Last updated {formatDateTime(medical.updatedAt, settings.timezone)}</p>
                </div>
              ) : (
                <p className="text-[13px] text-muted-foreground">No medical history recorded.</p>
              )}
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle>Clinic information</CardTitle>
          </CardHeader>
          <CardContent>
            <Details
              rows={[
                ["Patient ID", <span key="c" className="font-mono">{patient.patientCode}</span>],
                ["Registered", formatDate(patient.registrationDate, "long")],
                ["Category", patientCategoryLabels[patient.category]],
                ["Source", registrationSourceLabels[patient.registrationSource]],
                [
                  "Referred by",
                  patient.referrer ? (
                    <Link key="r" href={`/patients/${patient.referrer.id}`} className="text-brand hover:underline">
                      {patient.referrer.fullName} ({patient.referrer.patientCode})
                    </Link>
                  ) : (
                    patient.referredByName
                  ),
                ],
                ["Assigned dentist", patient.dentistName],
                ["Internal notes", patient.internalNotes],
              ]}
            />
          </CardContent>
        </Card>

        {pinned.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Pin className="size-4 text-warning" /> Pinned notes
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {pinned.map((n) => (
                <div key={n.id} className="rounded-lg border border-border bg-subtle px-3 py-2.5">
                  <p className="whitespace-pre-wrap text-[13px]">{n.body}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {n.author ?? "Staff"} · {formatDateTime(n.createdAt, settings.timezone)}
                  </p>
                </div>
              ))}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}

function Details({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl className="divide-y divide-border">
      {rows.map(([label, value]) => (
        <div key={label} className="grid grid-cols-[150px_1fr] gap-3 py-2.5 text-[13px] first:pt-0 last:pb-0">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="min-w-0 whitespace-pre-wrap break-words text-left">{value || <span className="text-muted-foreground/70">—</span>}</dd>
        </div>
      ))}
    </dl>
  );
}
