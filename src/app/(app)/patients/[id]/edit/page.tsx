import type { Metadata } from "next";
import Link from "@/components/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { can, forPatient, getSettings, requireUser } from "@/server/auth";
import { getPatient, listDentists } from "@/server/services/patients";
import { PageHeader } from "@/components/page-header";
import { NoAccess } from "@/components/no-access";
import { Alert } from "@/components/alert";
import { today } from "@/lib/dates";
import { PatientForm } from "../../patient-form";

export const metadata: Metadata = { title: "Edit patient" };

export default async function EditPatientPage({ params }: PageProps<"/patients/[id]/edit">) {
  const user = await requireUser();
  if (!can(user, "patients.edit")) return <NoAccess what="patient editing" />;
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [patient, settings, dentists, reader] = await Promise.all([getPatient(id), getSettings(), listDentists(), forPatient(user, id)]);
  if (!patient) notFound();
  const now = today(settings.timezone);
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        eyebrow={
          <span className="flex items-center gap-1.5">
            <Link href="/patients" className="hover:text-foreground">
              Patients
            </Link>
            <span>/</span>
            <Link href={`/patients/${id}`} className="hover:text-foreground">
              {patient.patientCode}
            </Link>
          </span>
        }
        title={`Edit ${patient.fullName}`}
        description="Changes are recorded in the audit log with the previous values."
      />
      {patient.deletedAt ? (
        <Alert variant="warning" title="Archived record">Restore this patient before editing.</Alert>
      ) : (
        <PatientForm
          mode="edit"
          today={now}
          dentists={dentists}
          showMedical={can(reader, "medical.view")}
          defaults={{
            ...patient,
            referredBy: patient.referrer,
            medical: can(reader, "medical.view") ? patient.medical : null,
          }}
        />
      )}
    </div>
  );
}
