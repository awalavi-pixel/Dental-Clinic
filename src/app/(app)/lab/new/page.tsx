import type { Metadata } from "next";
import Link from "@/components/link";
import { notFound } from "next/navigation";
import { can, forPatient, getSettings, requireUser } from "@/server/auth";
import { lastLaboratory } from "@/server/services/lab";
import { getPatient } from "@/server/services/patients";
import { Alert } from "@/components/alert";
import { ChoosePatient } from "@/components/choose-patient";
import { NoAccess } from "@/components/no-access";
import { PageHeader } from "@/components/page-header";
import { RecordClosed } from "@/components/record-closed";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { addDays } from "@/lib/dates";
import { readUuid } from "@/lib/search-params";
import { labFormData } from "../form-data";
import { LabOrderForm } from "../lab-order-form";

export const metadata: Metadata = { title: "New lab order" };

function Shell({ description, children }: { description?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        eyebrow={
          <Link href="/lab" className="hover:text-foreground">
            Lab Work
          </Link>
        }
        title="New lab order"
        description={description}
      />
      {children}
    </div>
  );
}

export default async function NewLabOrderPage({ searchParams }: PageProps<"/lab/new">) {
  const user = await requireUser();
  if (!can(user, "lab.manage")) return <NoAccess what="lab work" />;
  const [sp, settings] = await Promise.all([searchParams, getSettings()]);
  const patientId = readUuid(sp, "patient");
  if (!patientId) {
    return (
      <Shell description="Choose the patient the work is for.">
        <Card className="max-w-xl">
          <CardContent className="pt-6">
            <ChoosePatient basePath="/lab/new" />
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
          Restore it from the patient file before ordering lab work.
        </Alert>
      </Shell>
    );
  }
  const viewer = await forPatient(user, patientId);
  if (!can(viewer, "lab.manage")) {
    return (
      <Shell>
        <RecordClosed user={user} patient={patient} archived={false} />
      </Shell>
    );
  }

  const [data, last] = await Promise.all([labFormData(viewer, patient, settings), lastLaboratory()]);
  if (!data.laboratories.length) {
    return (
      <Shell>
        <Alert
          title="Add your dental laboratory first"
          action={
            can(user, "inventory.manage") && (
              <Button variant="outline" size="sm" asChild>
                <Link href="/inventory?tab=suppliers">Open suppliers</Link>
              </Button>
            )
          }
        >
          Laboratories are kept with the suppliers, under Inventory, with their phone number and contact person.
          {!can(user, "inventory.manage") && " The clinic manager can add it there."}
        </Alert>
      </Shell>
    );
  }
  const dentistId = [user.isDentist ? user.id : null, patient.assignedDentistId].find((id) => id && data.dentists.some((d) => d.id === id)) ?? "";
  return (
    <Shell description={`For ${patient.fullName} (${patient.patientCode}).`}>
      <LabOrderForm
        {...data}
        defaults={{
          dentistId,
          supplierId: data.laboratories.find((l) => l.id === last || data.laboratories.length === 1)?.id ?? "",
          work: "",
          teeth: [],
          shade: "",
          instructions: "",
          sentOn: data.today,
          dueOn: addDays(data.today, 7),
          receivedOn: "",
          fittedOn: "",
        }}
      />
    </Shell>
  );
}
