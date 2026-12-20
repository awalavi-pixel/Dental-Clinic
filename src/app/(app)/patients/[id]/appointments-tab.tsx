import Link from "next/link";
import { CalendarPlus, CalendarX2 } from "lucide-react";
import { can, type CurrentUser } from "@/server/auth";
import { listPatientAppointments } from "@/server/services/appointments";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/empty-state";
import { Table, TBody, TD, TH, THead, TR } from "@/components/table";
import { appointmentStatusMeta } from "@/lib/labels";
import { formatClock, formatDate, toZoned } from "@/lib/dates";

export async function AppointmentsTab({ patientId, user, timeZone, active }: { patientId: string; user: CurrentUser; timeZone: string; active: boolean }) {
  const rows = await listPatientAppointments(patientId);
  const book =
    active && can(user, "appointments.manage") ? (
      <Button variant="brand" size="sm" asChild>
        <Link href={`/appointments/new?patient=${patientId}`}>
          <CalendarPlus /> Book appointment
        </Link>
      </Button>
    ) : null;
  if (!rows.length) {
    return (
      <Card>
        <EmptyState icon={CalendarX2} title="No appointments yet" action={book} />
      </Card>
    );
  }
  return (
    <Card className="overflow-hidden">
      {book && <div className="flex justify-end border-b border-border px-5 py-3">{book}</div>}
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
    </Card>
  );
}
