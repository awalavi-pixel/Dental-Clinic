import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { can, forPatient, getSettings, requireUser } from "@/server/auth";
import { getPatient, listDentists } from "@/server/services/patients";
import { listPatientVisitOptions, listPrescribedMedicines, listTemplates } from "@/server/services/prescriptions";
import { NoAccess } from "@/components/no-access";
import { PageHeader } from "@/components/page-header";
import { RecordClosed } from "@/components/record-closed";
import { Alert } from "@/components/alert";
import { Card, CardContent } from "@/components/ui/card";
import { ChoosePatient } from "@/components/choose-patient";
import { ageOn, today as todayIn } from "@/lib/dates";
import { genderLabels } from "@/lib/labels";
import { readUuid } from "@/lib/search-params";
import { PrescriptionForm } from "../prescription-form";

export const metadata: Metadata = { title: "New prescription" };

function Shell({ description, children }: { description?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="New prescription" description={description} />
      {children}
    </div>
  );
}

export default async function NewPrescriptionPage({ searchParams }: PageProps<"/prescriptions/new">) {
  const user = await requireUser();
  if (!can(user, "prescriptions.write")) return <NoAccess what="prescriptions" />;
  const [sp, settings] = await Promise.all([searchParams, getSettings()]);
  const patientId = readUuid(sp, "patient");
  if (!patientId) {
    return (
      <Shell description="Choose the patient.">
        <Card className="max-w-xl">
          <CardContent className="pt-6">
            <ChoosePatient basePath="/prescriptions/new" />
          </CardContent>
        </Card>
      </Shell>
    );
  }
  const patient = await getPatient(patientId);
  if (!patient) notFound();
  if (patient.deletedAt) {
    return (
      <Shell>
        <Alert variant="warning" title="This patient's record is archived">
          Restore it from the patient file before writing a prescription.
        </Alert>
      </Shell>
    );
  }

  if (!can(await forPatient(user, patientId), "prescriptions.write")) {
    return (
      <Shell>
        <RecordClosed user={user} patient={patient} archived={false} />
      </Shell>
    );
  }

  const today = todayIn(settings.timezone);
  const [dentists, visits, templates, suggestions] = await Promise.all([listDentists(), listPatientVisitOptions(patientId), listTemplates(), listPrescribedMedicines()]);
  const visitParam = readUuid(sp, "visit");
  const defaultVisitId = visits.find((v) => v.id === visitParam)?.id ?? visits.find((v) => v.visitDate === today)?.id ?? "";
  const defaultDentistId = [user.isDentist ? user.id : null, patient.assignedDentistId].find((id) => id && dentists.some((d) => d.id === id)) ?? "";
  const summary = [patient.dateOfBirth ? `${ageOn(patient.dateOfBirth, today)} yrs` : null, patient.gender ? genderLabels[patient.gender] : null].filter(Boolean).join(" · ");
  const { medical } = patient;

  return (
    <Shell description={`For ${patient.fullName} (${patient.patientCode}). The prescription number is assigned when it is issued.`}>
      <PrescriptionForm
        patient={{
          id: patient.id,
          fullName: patient.fullName,
          patientCode: patient.patientCode,
          summary,
          allergies: medical?.allergies ?? null,
          medicalAlerts: medical?.medicalAlerts ?? null,
          currentMedications: medical?.currentMedications ?? null,
        }}
        dentists={dentists}
        defaultDentistId={defaultDentistId}
        visits={visits}
        defaultVisitId={defaultVisitId}
        templates={templates}
        suggestions={suggestions}
        today={today}
      />
    </Shell>
  );
}
