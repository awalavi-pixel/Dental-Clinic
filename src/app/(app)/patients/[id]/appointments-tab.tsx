import Link from "@/components/link";
import { BellRing, CalendarPlus, CalendarX2 } from "lucide-react";
import { can, type CurrentUser } from "@/server/auth";
import { listPatientAppointments } from "@/server/services/appointments";
import { listPatientFollowUps } from "@/server/services/followups";
import { listDentists, type PatientRecord } from "@/server/services/patients";
import { listActiveTreatments } from "@/server/services/treatments";
import type { ClinicSettings } from "@/server/services/settings";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/empty-state";
import { Table, TBody, TD, TH, THead, TR } from "@/components/table";
import { appointmentStatusMeta, followUpDisplayMeta, followUpDisplayStatus, priorityMeta } from "@/lib/labels";
import { formatClock, formatDate, formatDateTime, toZoned, today as todayIn } from "@/lib/dates";
import { fillTemplate, internationalNumber } from "@/lib/utils";
import { FollowUpRowActions, NewFollowUpButton, type FollowUpFormContext } from "../../follow-ups/follow-up-actions";
import { DueText } from "@/components/due-text";

export async function AppointmentsTab({ patient, user, settings, active }: { patient: PatientRecord; user: CurrentUser; settings: ClinicSettings; active: boolean }) {
  return (
    <div className="space-y-6">
      {can(user, "followups.manage") && <FollowUpsCard patient={patient} user={user} settings={settings} active={active} />}
      {can(user, "appointments.view") && <AppointmentsCard patientId={patient.id} user={user} timeZone={settings.timezone} active={active} />}
    </div>
  );
}

async function AppointmentsCard({ patientId, user, timeZone, active }: { patientId: string; user: CurrentUser; timeZone: string; active: boolean }) {
  const rows = await listPatientAppointments(patientId);
  const book =
    active && can(user, "appointments.manage") ? (
      <Button variant="brand" size="sm" asChild>
        <Link href={`/appointments/new?patient=${patientId}`}>
          <CalendarPlus /> Book appointment
        </Link>
      </Button>
    ) : null;
  return (
    <Card className="overflow-hidden">
      <CardHeader className="pb-4">
        <CardTitle>Appointments</CardTitle>
        {rows.length > 0 && book}
      </CardHeader>
      {!rows.length ? (
        <EmptyState icon={CalendarX2} title="No appointments yet" action={book} />
      ) : (
        <Table>
          <THead>
            <tr>
              <TH>Date</TH>
              <TH>Time</TH>
              <TH>Treatment</TH>
              <TH>Dentist</TH>
              <TH>Status</TH>
            </tr>
          </THead>
          <TBody>
            {rows.map((a) => {
              const start = toZoned(a.startsAt, timeZone);
              return (
                <TR key={a.id}>
                  <TD className="whitespace-nowrap">
                    <Link href={`/appointments/${a.id}`} className="font-medium hover:text-brand">
                      {formatDate(start.date, "long")}
                    </Link>
                  </TD>
                  <TD className="whitespace-nowrap tabular-nums">{formatClock(start.time)}</TD>
                  <TD className="text-muted-foreground">{a.treatmentName ?? "Consultation"}</TD>
                  <TD className="whitespace-nowrap">{a.dentistName}</TD>
                  <TD>
                    <StatusBadge meta={appointmentStatusMeta} value={a.status} />
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      )}
    </Card>
  );
}

async function FollowUpsCard({ patient, user, settings, active }: { patient: PatientRecord; user: CurrentUser; settings: ClinicSettings; active: boolean }) {
  const today = todayIn(settings.timezone);
  const [rows, dentists, treatments] = await Promise.all([listPatientFollowUps(patient.id), active ? listDentists() : [], active ? listActiveTreatments() : []]);
  const context: FollowUpFormContext = { dentists, treatments, today };
  const canBook = active && can(user, "appointments.manage");
  const add = active ? <NewFollowUpButton size="sm" patient={{ id: patient.id, fullName: patient.fullName, patientCode: patient.patientCode, phone: patient.phone }} context={context} /> : null;
  const chatPhone = internationalNumber(patient.whatsapp ?? patient.phone);

  return (
    <Card className="overflow-hidden">
      <CardHeader className="pb-4">
        <div>
          <CardTitle>Follow-ups</CardTitle>
          <CardDescription>Reminders for the clinic to contact {patient.fullName}. Booking the visit from a follow-up completes it.</CardDescription>
        </div>
        {rows.length > 0 && add}
      </CardHeader>
      {!rows.length ? (
        <EmptyState icon={BellRing} title="No follow-ups" description="Schedule one when the patient should be contacted later, e.g. a review after treatment." action={add} />
      ) : (
        <Table>
          <THead>
            <tr>
              <TH>Follow-up</TH>
              <TH>Due</TH>
              <TH>Status</TH>
              <TH />
            </tr>
          </THead>
          <TBody>
            {rows.map((f) => {
              const display = followUpDisplayStatus(f, today);
              const pending = f.status === "pending";
              const message = fillTemplate(settings.whatsappFollowUpTemplate, {
                patient: patient.fullName,
                clinic: settings.name,
                reason: f.reason,
                date: formatDate(f.dueDate, "long"),
                phone: settings.phone,
              });
              return (
                <TR key={f.id}>
                  <TD className="min-w-56">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-medium">{f.reason}</span>
                      {pending && f.priority !== "normal" && <StatusBadge meta={priorityMeta} value={f.priority} />}
                    </div>
                    <span className="block text-xs text-muted-foreground">{[f.treatmentName, f.dentistName].filter(Boolean).join(" · ") || "Any dentist"}</span>
                    {f.notes && <span className="block text-xs text-muted-foreground">{f.notes}</span>}
                  </TD>
                  <TD className="whitespace-nowrap">
                    {formatDate(f.dueDate)}
                    {pending && (
                      <span className="block text-xs">
                        <DueText dueDate={f.dueDate} today={today} />
                      </span>
                    )}
                  </TD>
                  <TD className="min-w-48">
                    <StatusBadge meta={followUpDisplayMeta} value={display} />
                    {f.outcome && <span className="mt-1 block text-xs text-muted-foreground">{f.outcome}</span>}
                    {f.status === "completed" && (
                      <span className="block text-xs text-muted-foreground">
                        {formatDateTime(f.completedAt, settings.timezone)}
                        {f.completedByName && ` by ${f.completedByName}`}
                      </span>
                    )}
                    {pending && f.lastContactedAt && <span className="mt-1 block text-xs text-muted-foreground">Last contacted {formatDateTime(f.lastContactedAt, settings.timezone)}</span>}
                  </TD>
                  <TD>
                    {pending && active && (
                      <FollowUpRowActions
                        followUp={{ id: f.id, patientId: patient.id, patientName: patient.fullName, dueDate: f.dueDate, reason: f.reason, priority: f.priority, notes: f.notes, dentistId: f.dentistId, treatmentId: f.treatmentId }}
                        whatsapp={{ message, chatUrl: `https://wa.me/${chatPhone}?text=${encodeURIComponent(message)}` }}
                        canBook={canBook}
                        context={context}
                      />
                    )}
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      )}
    </Card>
  );
}
