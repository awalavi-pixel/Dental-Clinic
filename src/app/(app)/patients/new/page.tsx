import type { Metadata } from "next";
import Link from "@/components/link";
import { can, getSettings, requireUser } from "@/server/auth";
import { listDentists } from "@/server/services/patients";
import { PageHeader } from "@/components/page-header";
import { NoAccess } from "@/components/no-access";
import { today } from "@/lib/dates";
import { PatientForm } from "../patient-form";

export const metadata: Metadata = { title: "Register patient" };

export default async function NewPatientPage() {
  const user = await requireUser();
  if (!can(user, "patients.create")) return <NoAccess what="patient registration" />;
  const [settings, dentists] = await Promise.all([getSettings(), listDentists()]);
  const now = today(settings.timezone);
  // A dentist who registers a patient treats them, unless they choose a colleague.
  const assignedDentistId = dentists.find((d) => d.id === user.id)?.id;
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        eyebrow={
          <Link href="/patients" className="hover:text-foreground">
            Patients
          </Link>
        }
        title="Register patient"
        description="A patient ID is assigned automatically when the record is saved."
      />
      <PatientForm mode="create" defaults={{ registrationDate: now, city: settings.city, assignedDentistId }} dentists={dentists} showMedical today={now} />
    </div>
  );
}
