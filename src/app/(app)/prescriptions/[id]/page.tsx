import { Fragment } from "react";
import Link from "@/components/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { FileDown, Pill } from "lucide-react";
import { can, forPatient, getSettings, requireUser } from "@/server/auth";
import { getPrescription } from "@/server/services/prescriptions";
import { NoAccess } from "@/components/no-access";
import { PageHeader } from "@/components/page-header";
import { RecordClosed } from "@/components/record-closed";
import { Alert } from "@/components/alert";
import { ShareButton } from "@/components/share-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ageOn, formatDate, formatDateTime } from "@/lib/dates";
import { genderLabels } from "@/lib/labels";
import { directions } from "@/lib/prescriptions";
import { readParam } from "@/lib/search-params";
import { CancelPrescriptionButton, SaveAsTemplateButton } from "../prescription-actions";

export async function generateMetadata({ params }: PageProps<"/prescriptions/[id]">): Promise<Metadata> {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return { title: "Prescription" };
  const user = await requireUser();
  if (!can(user, "medical.view")) return { title: "Prescription" };
  const prescription = await getPrescription(id);
  return { title: prescription ? `${prescription.rxNumber} · ${prescription.patient.fullName}` : "Prescription" };
}

export default async function PrescriptionPage({ params, searchParams }: PageProps<"/prescriptions/[id]">) {
  const user = await requireUser();
  if (!can(user, "medical.view")) return <NoAccess what="prescriptions" />;
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [prescription, settings, sp] = await Promise.all([getPrescription(id), getSettings(), searchParams]);
  if (!prescription) notFound();
  const p = prescription.patient;
  if (!can(await forPatient(user, p.id), "medical.view")) {
    return (
      <div className="mx-auto max-w-5xl">
        <PageHeader title={prescription.rxNumber} />
        <RecordClosed user={user} patient={p} archived={p.archived} />
      </div>
    );
  }
  const cancelled = !!prescription.deletedAt;
  const canWrite = can(user, "prescriptions.write");
  const ageSex = [p.dateOfBirth ? `${ageOn(p.dateOfBirth, prescription.issuedOn)} yrs` : null, p.gender ? genderLabels[p.gender] : null].filter(Boolean).join(" · ");

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {readParam(sp, "created") && !cancelled && (
        <Alert variant="success" title={`Prescription ${prescription.rxNumber} issued`}>
          Download the PDF to print it or share it with the patient.
        </Alert>
      )}
      {cancelled && (
        <Alert variant="warning" title="Cancelled prescription">
          Cancelled {formatDateTime(prescription.deletedAt, settings.timezone)}
          {prescription.deletedByName && ` by ${prescription.deletedByName}`}: {prescription.deleteReason}
        </Alert>
      )}

      <section className="rounded-2xl border border-border bg-card p-5 shadow-card sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-mono text-[22px] font-semibold tracking-tight">{prescription.rxNumber}</h1>
              {cancelled && <Badge tone="red">Cancelled</Badge>}
            </div>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted-foreground">
              <Link href={`/patients/${p.id}?tab=prescriptions`} className="font-medium text-foreground hover:text-brand">
                {p.fullName}
              </Link>
              <span className="font-mono">{p.patientCode}</span>
              {ageSex && <span>{ageSex}</span>}
            </p>
            <p className="mt-1 text-[13px] text-muted-foreground">
              {formatDate(prescription.issuedOn, "long")} · {prescription.dentist.fullName}
              {prescription.visitDate && ` · Visit of ${formatDate(prescription.visitDate)}`}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" asChild>
              <a href={`/prescriptions/${prescription.id}/pdf`} target="_blank" rel="noreferrer">
                <FileDown /> PDF
              </a>
            </Button>
            <ShareButton href={`/prescriptions/${prescription.id}/pdf`} />
            {canWrite && prescription.items.length > 0 && (
              <SaveAsTemplateButton
                content={{
                  diagnosis: prescription.diagnosis ?? "",
                  advice: prescription.advice ?? "",
                  items: prescription.items.map((i) => ({ medicine: i.medicine, dosage: i.dosage ?? "", frequency: i.frequency ?? "", duration: i.duration ?? "", instructions: i.instructions ?? "" })),
                }}
              />
            )}
            {canWrite && !p.archived && (
              <Button variant="outline" size="sm" asChild>
                <Link href={`/prescriptions/new?patient=${p.id}`}>
                  <Pill /> New prescription
                </Link>
              </Button>
            )}
            {canWrite && !cancelled && <CancelPrescriptionButton id={prescription.id} rxNumber={prescription.rxNumber} />}
          </div>
        </div>
        {(p.allergies || p.medicalAlerts) && (
          <Alert variant="danger" className="mt-4">
            {p.allergies && (
              <span className="block">
                <strong>Allergies:</strong> {p.allergies}
              </span>
            )}
            {p.medicalAlerts && (
              <span className="block">
                <strong>Medical alert:</strong> {p.medicalAlerts}
              </span>
            )}
          </Alert>
        )}
      </section>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Card>
          <CardHeader>
            <CardTitle>Medicines</CardTitle>
          </CardHeader>
          <CardContent className="pt-2">
            {prescription.items.length === 0 ? (
              <p className="text-[13px] text-muted-foreground">No medicines; advice only.</p>
            ) : (
              <ol className="divide-y divide-border">
                {prescription.items.map((item, i) => (
                  <li key={item.id} className="flex gap-3 py-3">
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold tabular-nums">{i + 1}</span>
                    <div className="min-w-0">
                      <p className="font-medium">{item.medicine}</p>
                      <p className="text-[13px] text-muted-foreground">
                        {directions(item).map((part, j) => (
                          <Fragment key={j}>
                            {j > 0 && " · "}
                            <bdi>{part}</bdi>
                          </Fragment>
                        ))}
                        {directions(item).length === 0 && "No directions recorded"}
                      </p>
                      {item.instructions && (
                        <p className="text-[13px]">
                          <bdi>{item.instructions}</bdi>
                        </p>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Diagnosis and advice</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-[13px]">
              <div>
                <p className="text-xs text-muted-foreground">Diagnosis</p>
                <p className="whitespace-pre-line">{prescription.diagnosis ?? "—"}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Advice</p>
                <p className="whitespace-pre-line">{prescription.advice ?? "—"}</p>
              </div>
              {prescription.notes && (
                <div>
                  <p className="text-xs text-muted-foreground">Internal notes (not printed)</p>
                  <p className="whitespace-pre-line">{prescription.notes}</p>
                </div>
              )}
            </CardContent>
          </Card>
          <p className="px-1 text-xs text-muted-foreground">
            Issued {formatDateTime(prescription.createdAt, settings.timezone)}
            {prescription.createdByName && ` by ${prescription.createdByName}`}.{" "}
            <Link href={`/patients/${p.id}?tab=timeline`} className="text-brand hover:underline">
              Full history in the patient timeline
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
