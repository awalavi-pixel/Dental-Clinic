"use client";
import Link from "@/components/link";
import { useState } from "react";
import { BellPlus, CalendarPlus, Ellipsis, MessageCircle, Phone, UserRoundX } from "lucide-react";
import { useAction } from "@/components/form";
import type { PickedPatient } from "@/components/patient-picker";
import { ReasonDialogContent } from "@/components/reason-dialog";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { logPatientMessage } from "@/server/actions/appointments";
import { markPatientInactive } from "@/server/actions/patients";
import { FollowUpFormDialog, type FollowUpFormContext } from "./follow-up-actions";

/** Ways to bring a patient back: write, book, call, or call again on another day. Or leave them in peace. */
export function RecallActions({
  patient,
  whatsapp,
  bookHref,
  canMarkInactive,
  context,
}: {
  patient: PickedPatient;
  whatsapp: { chatUrl: string; message: string };
  /** Null for people who may not book visits. */
  bookHref: string | null;
  canMarkInactive: boolean;
  context: FollowUpFormContext;
}) {
  const [dialog, setDialog] = useState<"call" | "follow-up" | "inactive" | null>(null);
  const close = () => setDialog(null);
  const log = useAction(logPatientMessage, { toastSuccess: false });

  return (
    <div className="flex items-center justify-end gap-1">
      <Button variant="ghost" size="icon-sm" asChild>
        <a
          href={whatsapp.chatUrl}
          target="_blank"
          rel="noreferrer"
          title="Message on WhatsApp"
          aria-label={`Message ${patient.fullName} on WhatsApp`}
          onClick={() => log.execute({ patientId: patient.id, channel: "whatsapp", purpose: "recall", body: whatsapp.message })}
        >
          <MessageCircle />
        </a>
      </Button>
      {bookHref && (
        <Button variant="outline" size="xs" asChild>
          <Link href={bookHref}>
            <CalendarPlus /> Book
          </Link>
        </Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label="More actions">
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem onSelect={() => setDialog("call")}>
            <Phone /> Log a phone call
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setDialog("follow-up")}>
            <BellPlus /> Schedule a follow-up
          </DropdownMenuItem>
          {canMarkInactive && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setDialog("inactive")}>
                <UserRoundX /> Mark as inactive
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={dialog === "call"} onOpenChange={(open) => !open && close()}>
        <ReasonDialogContent
          title="Log a phone call"
          description={`Kept in ${patient.fullName}'s messages. To call again on a certain day, schedule a follow-up.`}
          label="What was discussed"
          confirmLabel="Save call"
          destructive={false}
          placeholder="e.g. No answer"
          action={(note) => logPatientMessage({ patientId: patient.id, channel: "phone", purpose: "recall", body: note })}
          onClose={close}
        />
      </Dialog>
      <Dialog open={dialog === "inactive"} onOpenChange={(open) => !open && close()}>
        <ReasonDialogContent
          title="Mark as inactive"
          description={`For a patient who will not be coming back. ${patient.fullName} leaves this list; booking a visit makes them active again.`}
          confirmLabel="Mark as inactive"
          destructive={false}
          placeholder="e.g. Moved to another city"
          action={(reason) => markPatientInactive(patient.id, reason)}
          onClose={close}
        />
      </Dialog>
      <FollowUpFormDialog open={dialog === "follow-up"} onOpenChange={(open) => !open && close()} target={{ kind: "create", patient }} context={context} />
    </div>
  );
}
