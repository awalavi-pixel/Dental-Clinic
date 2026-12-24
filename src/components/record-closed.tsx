import Link from "@/components/link";
import { CalendarPlus } from "lucide-react";
import { can, type CurrentUser } from "@/server/auth";
import { Alert } from "./alert";
import { Button } from "./ui/button";

/** On the file of a patient someone else treats: why a dentist sees no clinical record, and how to take the patient on. */
export function RecordClosed({ user, patient, archived }: { user: CurrentUser; patient: { id: string; fullName: string }; archived: boolean }) {
  const canBook = !archived && user.isDentist && can(user, "appointments.manage");
  return (
    <Alert
      title={`You do not treat ${patient.fullName}`}
      action={
        canBook && (
          <Button variant="outline" size="sm" asChild>
            <Link href={`/appointments/new?patient=${patient.id}&dentist=${user.id}`}>
              <CalendarPlus /> Book with me
            </Link>
          </Button>
        )
      }
    >
      Dentists open the medical history, chart, treatments, prescriptions and documents of their own patients.
      {!archived && " This record opens once the patient is booked with you or has you as their dentist, and the audit log keeps track of it."}
    </Alert>
  );
}
