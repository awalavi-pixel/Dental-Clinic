import type { Metadata } from "next";
import Link from "@/components/link";
import { notFound } from "next/navigation";
import { can, forPatient, getSettings, requireUser } from "@/server/auth";
import { getAppointment } from "@/server/services/appointments";
import { getVisitForRecording } from "@/server/services/clinical";
import { getPatient, listDentists } from "@/server/services/patients";
import { listActiveTreatments } from "@/server/services/treatments";
import { listOpenPlanItems } from "@/server/services/treatment-plans";
import { getChart } from "@/server/services/dental-chart";
import { listDiscountAuthorizers } from "@/server/services/billing";
import { listPatientLabOrders } from "@/server/services/lab";
import { NoAccess } from "@/components/no-access";
import { PageHeader } from "@/components/page-header";
import { RecordClosed } from "@/components/record-closed";
import { Alert } from "@/components/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ageOn, formatDate, formatTime, today } from "@/lib/dates";
import { labStage, labWorkName } from "@/lib/lab";
import { readUuid } from "@/lib/search-params";
import type { PaymentMethod } from "@/lib/billing";
import type { ToothNotation } from "@/lib/teeth";
import { ChoosePatient } from "@/components/choose-patient";
import { RecordForm } from "./record-form";

export const metadata: Metadata = { title: "Record treatment" };

function Shell({ description, children }: { description?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="Record treatment" description={description} />
      {children}
    </div>
  );
}

export default async function RecordTreatmentPage({ searchParams }: PageProps<"/treatments/record">) {
  const user = await requireUser();
  if (!can(user, "clinical.write")) return <NoAccess what="treatment recording" />;
  const [sp, settings] = await Promise.all([searchParams, getSettings()]);
  const clinicToday = today(settings.timezone);

  let patientId = readUuid(sp, "patient");
  let visit = null;
  const visitParam = readUuid(sp, "visit");
  const appointmentParam = readUuid(sp, "appointment");
  if (visitParam) {
    visit = await getVisitForRecording(visitParam);
    if (!visit) notFound();
    patientId = visit.patientId;
  } else if (appointmentParam) {
    const appointment = await getAppointment(appointmentParam);
    if (!appointment) notFound();
    if (!appointment.visitId) {
      return (
        <Shell>
          <Alert
            variant="warning"
            title="Check the patient in first"
            action={
              <Button variant="outline" size="sm" asChild>
                <Link href={`/appointments/${appointment.id}`}>Open appointment</Link>
              </Button>
            }
          >
            Treatment is recorded against the visit that opens when {appointment.patientName} is checked in.
          </Alert>
        </Shell>
      );
    }
    visit = await getVisitForRecording(appointment.visitId);
    patientId = appointment.patientId;
  }

  if (!patientId) {
    return (
      <Shell description="Choose the patient whose treatment you are recording.">
        <Card className="max-w-xl">
          <CardContent className="pt-6">
            <ChoosePatient basePath="/treatments/record" />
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
          Restore it from the patient file before recording treatment.
        </Alert>
      </Shell>
    );
  }

  if (!can(await forPatient(user, patientId), "clinical.write")) {
    return (
      <Shell>
        <RecordClosed user={user} patient={patient} archived={false} />
      </Shell>
    );
  }

  const [dentists, treatments, planItems, chart, authorizers, labOrders] = await Promise.all([
    listDentists(),
    listActiveTreatments(),
    listOpenPlanItems(patientId),
    getChart(patientId),
    listDiscountAuthorizers(settings),
    can(user, "lab.manage") ? listPatientLabOrders(patientId) : [],
  ]);
  const notation = settings.toothNumbering as ToothNotation;
  const age = patient.dateOfBirth ? ageOn(patient.dateOfBirth, clinicToday) : null;
  const defaultDentistId = [visit?.dentistId, patient.assignedDentistId, user.isDentist ? user.id : null].find((id) => id && dentists.some((d) => d.id === id)) ?? dentists[0]?.id ?? "";
  const planItemParam = readUuid(sp, "planItem");

  return (
    <Shell
      description={
        visit
          ? `For the visit of ${formatDate(visit.visitDate, "long")}${visit.appointmentStartsAt ? ` (appointment at ${formatTime(visit.appointmentStartsAt, settings.timezone)})` : ""}.`
          : "Saved to the patient's visit on the treatment date; a visit is opened if there is none."
      }
    >
      <RecordForm
        patient={{
          id: patient.id,
          fullName: patient.fullName,
          patientCode: patient.patientCode,
          age,
          alerts: patient.medical?.medicalAlerts ?? null,
          allergies: patient.medical?.allergies ?? null,
          conditions: patient.medical?.conditions ?? [],
        }}
        visit={visit ? { id: visit.id, visitDate: visit.visitDate, status: visit.status } : null}
        defaults={{
          dentistId: defaultDentistId,
          performedOn: visit?.visitDate ?? clinicToday,
          reason: visit?.reason ?? "",
          findings: visit?.clinicalFindings ?? "",
          diagnosis: visit?.diagnosis ?? "",
        }}
        today={clinicToday}
        dentists={dentists}
        treatments={treatments}
        planItems={planItems}
        initialPlanItemId={planItemParam && planItems.some((p) => p.id === planItemParam) ? planItemParam : null}
        chart={Object.fromEntries(chart.map((c) => [c.tooth, c]))}
        labWork={labOrders.filter((o) => labStage(o) === "back").map((o) => ({ id: o.id, name: labWorkName(o, notation) }))}
        notation={notation}
        defaultDentition={age !== null && age < 6 ? "primary" : "permanent"}
        billing={{
          canCreate: can(user, "billing.create"),
          canReceive: can(user, "payments.record"),
          methods: settings.enabledPaymentMethods as PaymentMethod[],
          authorizers,
          defaultAuthorizerId: authorizers.some((a) => a.id === user.id) ? user.id : "",
          currency: settings.currency,
        }}
      />
    </Shell>
  );
}
