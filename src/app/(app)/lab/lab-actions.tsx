"use client";
import Link from "@/components/link";
import { useState } from "react";
import { Ban, CalendarPlus, Check, Ellipsis, FileDown, MessageCircle, PackageCheck, Pencil, Undo2 } from "lucide-react";
import { Field, Form, SubmitButton, useAction, useSubmit } from "@/components/form";
import { ReasonDialogContent } from "@/components/reason-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input, Textarea } from "@/components/ui/input";
import { logPatientMessage } from "@/server/actions/appointments";
import { cancelLabOrderAction, fitLabOrderAction, receiveLabOrderAction, sendBackLabOrderAction } from "@/server/actions/lab";
import type { LabStage } from "@/lib/lab";

export type LabActionsProps = {
  order: { id: string; name: string; stage: LabStage; patientId: string; patientName: string; dentistId: string };
  /** Tells the patient that the work is back; null while there is nothing to tell. */
  whatsapp: { chatUrl: string; message: string } | null;
  /** The patient has no visit booked, and this person can book one. */
  offerBooking: boolean;
  today: string;
  size?: "xs" | "sm";
};

/** The next step for a piece of lab work, with the rest in a menu. */
export function LabOrderActions({ order, whatsapp, offerBooking, today, size = "xs" }: LabActionsProps) {
  const [dialog, setDialog] = useState<"send-back" | "cancel" | null>(null);
  const close = () => setDialog(null);
  const receive = useAction(receiveLabOrderAction);
  const fit = useAction(fitLabOrderAction);
  const log = useAction(logPatientMessage, { toastSuccess: false });
  const { id, stage } = order;

  return (
    <div className="flex items-center justify-end gap-1">
      {stage === "at_lab" && (
        <Button variant="outline" size={size} disabled={receive.pending} onClick={() => receive.execute(id)}>
          <PackageCheck /> Came back
        </Button>
      )}
      {stage === "back" && whatsapp && (
        <Button variant="ghost" size="icon-sm" asChild>
          <a
            href={whatsapp.chatUrl}
            target="_blank"
            rel="noreferrer"
            title="Message on WhatsApp"
            aria-label={`Message ${order.patientName} on WhatsApp`}
            onClick={() => log.execute({ patientId: order.patientId, channel: "whatsapp", purpose: "lab_work", body: whatsapp.message })}
          >
            <MessageCircle />
          </a>
        </Button>
      )}
      {stage === "back" && offerBooking && (
        <Button variant="outline" size={size} asChild>
          <Link href={`/appointments/new?patient=${order.patientId}&dentist=${order.dentistId}`}>
            <CalendarPlus /> Book
          </Link>
        </Button>
      )}
      {stage === "back" && !offerBooking && (
        <Button variant="outline" size={size} disabled={fit.pending} onClick={() => fit.execute(id)}>
          <Check /> Fitted
        </Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label="More actions">
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem asChild>
            <a href={`/lab/${id}/pdf`} target="_blank" rel="noreferrer">
              <FileDown /> Slip for the laboratory
            </a>
          </DropdownMenuItem>
          {stage !== "cancelled" && (
            <DropdownMenuItem asChild>
              <Link href={`/lab/${id}/edit`}>
                <Pencil /> Change the order
              </Link>
            </DropdownMenuItem>
          )}
          {stage === "back" && offerBooking && (
            <DropdownMenuItem onSelect={() => fit.execute(id)}>
              <Check /> Fitted today
            </DropdownMenuItem>
          )}
          {stage === "back" && (
            <DropdownMenuItem onSelect={() => setDialog("send-back")}>
              <Undo2 /> Send back to the laboratory
            </DropdownMenuItem>
          )}
          {(stage === "at_lab" || stage === "back") && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem destructive onSelect={() => setDialog("cancel")}>
                <Ban /> Cancel the order
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={dialog === "send-back"} onOpenChange={(open) => !open && close()}>
        <DialogContent size="sm">
          <SendBackForm order={order} today={today} onDone={close} />
        </DialogContent>
      </Dialog>
      <Dialog open={dialog === "cancel"} onOpenChange={(open) => !open && close()}>
        <ReasonDialogContent
          title="Cancel the lab order"
          description={`${order.name} for ${order.patientName}. The order stays on file with the reason; tell the laboratory yourself.`}
          confirmLabel="Cancel the order"
          placeholder="e.g. Patient chose another treatment"
          action={(reason) => cancelLabOrderAction(id, reason)}
          onClose={close}
        />
      </Dialog>
    </div>
  );
}

// Rendered inside DialogContent, which unmounts on close: each opening starts empty, without old errors.
function SendBackForm({ order, today, onDone }: { order: LabActionsProps["order"]; today: string; onDone: () => void }) {
  const [correction, setCorrection] = useState("");
  const [dueOn, setDueOn] = useState("");
  const form = useSubmit((input: { correction: string; dueOn: string }) => sendBackLabOrderAction(order.id, input), { onSuccess: onDone });
  return (
    <Form
      onSubmit={(e) => {
        e.preventDefault();
        form.submit({ correction, dueOn });
      }}
    >
      <DialogHeader>
        <DialogTitle>Send back to the laboratory</DialogTitle>
        <DialogDescription>
          {order.name} for {order.patientName}. It counts as sent today.
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-4">
        <Field label="What to correct" htmlFor="lab-correction" required error={form.error("correction")} hint="Added to the instructions and printed on the new slip">
          <Textarea id="lab-correction" rows={3} value={correction} onChange={(e) => setCorrection(e.target.value)} placeholder="e.g. Open margin on the distal side" autoFocus />
        </Field>
        <Field label="Expected back" htmlFor="lab-back-again" required error={form.error("dueOn")}>
          <Input id="lab-back-again" type="date" min={today} value={dueOn} onChange={(e) => setDueOn(e.target.value)} />
        </Field>
      </DialogBody>
      <DialogFooter>
        <Button variant="outline" onClick={onDone}>
          Close
        </Button>
        <SubmitButton variant="brand" pending={form.pending}>
          Send back
        </SubmitButton>
      </DialogFooter>
    </Form>
  );
}
