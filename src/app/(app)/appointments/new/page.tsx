import type { Metadata } from "next";
import Link from "next/link";
import { Stethoscope } from "lucide-react";
import { can, getSettings, requireUser } from "@/server/auth";
import { dentistBusySlots, listBookableDentists } from "@/server/services/appointments";
import { listActiveTreatments } from "@/server/services/treatments";
import { getPatientBrief } from "@/server/services/patients";
import { getPendingFollowUp } from "@/server/services/followups";
import { PageHeader } from "@/components/page-header";
import { NoAccess } from "@/components/no-access";
import { EmptyState } from "@/components/empty-state";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { isTimeString, minutesOfDay, toZoned } from "@/lib/dates";
import { readDate, readParam, readUuid } from "@/lib/search-params";
import { BookingForm } from "./booking-form";

export const metadata: Metadata = { title: "Book appointment" };

export default async function NewAppointmentPage({ searchParams }: PageProps<"/appointments/new">) {
  const user = await requireUser();
  if (!can(user, "appointments.manage")) return <NoAccess what="appointment booking" />;
  const [settings, sp, dentists, treatments] = await Promise.all([getSettings(), searchParams, listBookableDentists(), listActiveTreatments()]);

  if (!dentists.length) {
    return (
      <Card className="mx-auto mt-10 max-w-lg">
        <EmptyState
          icon={Stethoscope}
          title="No dentists yet"
          description="Add at least one dentist in Staff & Doctors before booking appointments."
          action={
            can(user, "staff.manage") && (
              <Button asChild variant="brand">
                <Link href="/staff">Go to Staff & Doctors</Link>
              </Button>
            )
          }
        />
      </Card>
    );
  }

  const now = toZoned(new Date(), settings.timezone);
  const followUp = readUuid(sp, "followUp") ? await getPendingFollowUp(readUuid(sp, "followUp")!) : null;
  const patientId = followUp?.patientId ?? readUuid(sp, "patient");
  const patient = patientId ? await getPatientBrief(patientId) : null;
  const accepting = dentists.filter((d) => d.accepting);
  const askedFor = readUuid(sp, "dentist") ?? followUp?.dentistId;
  const preferred = [askedFor, patient?.assignedDentistId, user.isDentist ? user.id : null].find(
    (id) => id && accepting.some((d) => d.id === id),
  );
  const dentistId = preferred ?? accepting[0]?.id ?? dentists[0].id;
  const requestedDate = readDate(sp, "date");
  const date = requestedDate && requestedDate >= now.date ? requestedDate : now.date;
  const requestedTime = readParam(sp, "time");
  const initialBusy = await dentistBusySlots(dentistId, date, settings);

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        eyebrow={
          <Link href="/appointments" className="hover:text-foreground">
            Appointments
          </Link>
        }
        title="Book appointment"
        description={followUp ? `Follow-up: ${followUp.reason}` : "Double bookings are blocked automatically; reminders are scheduled when reminders are enabled in Settings."}
      />
      <BookingForm
        dentists={dentists}
        treatments={treatments}
        hours={{ opening: settings.openingTime, closing: settings.closingTime, step: settings.slotMinutes }}
        defaults={{
          patient: patient && { id: patient.id, fullName: patient.fullName, patientCode: patient.patientCode, phone: patient.phone },
          dentistId,
          isDentistChosen: askedFor === dentistId,
          date,
          time: requestedTime && isTimeString(requestedTime) ? requestedTime.slice(0, 5) : "",
          duration: treatments.find((t) => t.id === followUp?.treatmentId)?.durationMinutes ?? settings.defaultAppointmentMinutes,
          followUpId: followUp?.id ?? null,
          treatmentId: followUp?.treatmentId ?? null,
          notes: followUp?.reason ?? null,
        }}
        initialBusy={initialBusy}
        today={now.date}
        nowMinutes={minutesOfDay(now.time)}
        canCreatePatient={can(user, "patients.create")}
      />
    </div>
  );
}
