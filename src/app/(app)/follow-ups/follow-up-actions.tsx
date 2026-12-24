"use client";
import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { BellPlus, CalendarPlus, Check, Ellipsis, MessageCircle, Pencil, Phone, X } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Field, Form, SubmitButton, useAction, useSubmit } from "@/components/form";
import { PatientPicker, type PickedPatient } from "@/components/patient-picker";
import { FollowUpReasonInput } from "@/components/follow-up-reason";
import { ReasonDialogContent } from "@/components/reason-dialog";
import { TreatmentSelect } from "@/components/treatment-select";
import { cancelFollowUpAction, completeFollowUpAction, createFollowUpAction, updateFollowUpAction } from "@/server/actions/followups";
import { logPatientMessage } from "@/server/actions/appointments";
import type { TreatmentOption } from "@/server/services/treatments";
import { PRIORITIES, type Priority } from "@/lib/billing";
import { addDays, addMonths } from "@/lib/dates";
import { priorityMeta } from "@/lib/labels";
import { cn } from "@/lib/utils";

export type FollowUpFormContext = {
  dentists: { id: string; fullName: string }[];
  treatments: TreatmentOption[];
  today: string;
};

export type FollowUpValues = {
  id: string;
  patientId: string;
  patientName: string;
  dueDate: string;
  reason: string;
  priority: Priority;
  notes: string | null;
  dentistId: string | null;
  treatmentId: string | null;
};

type Target = { kind: "create"; patient: PickedPatient | null } | { kind: "edit"; followUp: FollowUpValues };

const DUE_PRESETS: { label: string; date: (today: string) => string }[] = [
  { label: "1 week", date: (t) => addDays(t, 7) },
  { label: "2 weeks", date: (t) => addDays(t, 14) },
  { label: "1 month", date: (t) => addMonths(t, 1) },
  { label: "3 months", date: (t) => addMonths(t, 3) },
  { label: "6 months", date: (t) => addMonths(t, 6) },
];

/** Opens the form for a new follow-up; `patient` fixes the patient (from the patient file). */
export function NewFollowUpButton({ patient, context, size = "default" }: { patient: PickedPatient | null; context: FollowUpFormContext; size?: ButtonProps["size"] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={patient ? "outline" : "brand"} size={size} onClick={() => setOpen(true)}>
        <BellPlus /> {patient ? "Add follow-up" : "New follow-up"}
      </Button>
      <FollowUpFormDialog open={open} onOpenChange={setOpen} target={{ kind: "create", patient }} context={context} />
    </>
  );
}

/** The same form, opened by the address of the page (a shortcut from elsewhere). Closing it goes on to `closeHref`. */
export function NewFollowUpByLink({ context, closeHref }: { context: FollowUpFormContext; closeHref: string }) {
  const router = useRouter();
  return <FollowUpFormDialog open onOpenChange={() => router.replace(closeHref)} target={{ kind: "create", patient: null }} context={context} />;
}

export function FollowUpFormDialog({ open, onOpenChange, target, context }: { open: boolean; onOpenChange: (open: boolean) => void; target: Target; context: FollowUpFormContext }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <FollowUpForm target={target} context={context} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

// Rendered inside DialogContent, which unmounts on close: each opening starts from the saved values, without old errors.
function FollowUpForm({ target, context, onDone }: { target: Target; context: FollowUpFormContext; onDone: () => void }) {
  const initial = target.kind === "edit" ? target.followUp : null;
  const fixedPatient = target.kind === "create" ? target.patient : null;
  const [patient, setPatient] = useState<PickedPatient | null>(fixedPatient);
  const [reason, setReason] = useState(initial?.reason ?? "");
  const [dueDate, setDueDate] = useState(initial?.dueDate ?? "");
  const [priority, setPriority] = useState<Priority>(initial?.priority ?? "normal");
  const [dentistId, setDentistId] = useState(initial?.dentistId ?? "");
  const [treatmentId, setTreatmentId] = useState(initial?.treatmentId ?? "");
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const form = useSubmit(
    (values: { dueDate: string; reason: string; priority: Priority; notes: string; dentistId: string; treatmentId: string }) =>
      target.kind === "edit" ? updateFollowUpAction(target.followUp.id, values) : createFollowUpAction({ ...values, patientId: patient?.id ?? "" }),
    { onSuccess: onDone },
  );

  return (
    <Form
      onSubmit={(e) => {
        e.preventDefault();
        form.submit({ dueDate, reason, priority, notes, dentistId, treatmentId });
      }}
    >
      <DialogHeader>
        <DialogTitle>{target.kind === "edit" ? "Edit follow-up" : "New follow-up"}</DialogTitle>
        <DialogDescription>
          {target.kind === "edit"
            ? `For ${target.followUp.patientName}.`
            : "A reminder for the clinic to contact the patient. It appears on the follow-up list from its due date."}
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-4">
        {target.kind === "create" && (
          <Field label="Patient" required error={form.error("patientId")}>
            <PatientPicker value={patient} onChange={setPatient} disabled={!!fixedPatient} autoFocus={!fixedPatient} />
          </Field>
        )}
        <Field label="Reason" htmlFor="fu-reason" required error={form.error("reason")}>
          <FollowUpReasonInput id="fu-reason" value={reason} onChange={setReason} placeholder="e.g. Root canal review" />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Due date" htmlFor="fu-due" required error={form.error("dueDate")}>
            <Input id="fu-due" type="date" min={context.today} value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </Field>
          <Field label="Priority" htmlFor="fu-priority" error={form.error("priority")}>
            <Select id="fu-priority" value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {priorityMeta[p].label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="-mt-2 flex flex-wrap gap-1.5">
          {DUE_PRESETS.map((preset) => {
            const date = preset.date(context.today);
            return (
              <Button key={preset.label} variant="outline" size="xs" className={cn(dueDate === date && "border-brand text-brand")} onClick={() => setDueDate(date)}>
                In {preset.label}
              </Button>
            );
          })}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Dentist" htmlFor="fu-dentist" error={form.error("dentistId")}>
            <Select id="fu-dentist" value={dentistId} onChange={(e) => setDentistId(e.target.value)}>
              <option value="">Any dentist</option>
              {context.dentists.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.fullName}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Treatment" htmlFor="fu-treatment" hint="Used when booking the visit" error={form.error("treatmentId")}>
            <TreatmentSelect id="fu-treatment" treatments={context.treatments} value={treatmentId} onChange={setTreatmentId} />
          </Field>
        </div>
        <Field label="Notes" htmlFor="fu-notes" error={form.error("notes")}>
          <Textarea id="fu-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional, for the person who calls" />
        </Field>
      </DialogBody>
      <DialogFooter>
        <Button variant="outline" onClick={onDone}>
          Close
        </Button>
        <SubmitButton variant="brand" pending={form.pending}>
          {target.kind === "edit" ? "Save changes" : "Schedule follow-up"}
        </SubmitButton>
      </DialogFooter>
    </Form>
  );
}

type Dialogs = "done" | "cancel" | "call" | "edit" | null;

/** Actions on a pending follow-up: message, book, complete, and the rest in a menu. */
export function FollowUpRowActions({
  followUp,
  whatsapp,
  canBook,
  context,
}: {
  followUp: FollowUpValues;
  whatsapp: { chatUrl: string; message: string };
  canBook: boolean;
  context: FollowUpFormContext;
}) {
  const [dialog, setDialog] = useState<Dialogs>(null);
  const close = () => setDialog(null);
  const log = useAction(logPatientMessage, { toastSuccess: false });
  const openChange = (name: Exclude<Dialogs, null>) => (open: boolean) => setDialog(open ? name : null);

  return (
    <div className="flex items-center justify-end gap-1">
      <Button variant="ghost" size="icon-sm" asChild>
        <a
          href={whatsapp.chatUrl}
          target="_blank"
          rel="noreferrer"
          title="Message on WhatsApp"
          aria-label={`Message ${followUp.patientName} on WhatsApp`}
          onClick={() => log.execute({ patientId: followUp.patientId, followUpId: followUp.id, channel: "whatsapp", purpose: "follow_up", body: whatsapp.message })}
        >
          <MessageCircle />
        </a>
      </Button>
      {canBook && (
        <Button variant="outline" size="xs" asChild>
          <Link href={`/appointments/new?followUp=${followUp.id}`}>
            <CalendarPlus /> Book
          </Link>
        </Button>
      )}
      <Button variant="outline" size="xs" onClick={() => setDialog("done")}>
        <Check /> Done
      </Button>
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
          <DropdownMenuItem onSelect={() => setDialog("edit")}>
            <Pencil /> Edit or reschedule
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem destructive onSelect={() => setDialog("cancel")}>
            <X /> Cancel follow-up
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={dialog === "done"} onOpenChange={openChange("done")}>
        <ReasonDialogContent
          title="Complete follow-up"
          description={`${followUp.patientName}: ${followUp.reason}. Booking the visit from here completes it automatically.`}
          label="Outcome"
          confirmLabel="Mark as done"
          destructive={false}
          placeholder="e.g. Spoke to the patient, no pain, healing well"
          action={(outcome) => completeFollowUpAction(followUp.id, outcome)}
          onClose={close}
        />
      </Dialog>
      <Dialog open={dialog === "call"} onOpenChange={openChange("call")}>
        <ReasonDialogContent
          title="Log a phone call"
          description={`Kept in ${followUp.patientName}'s messages. The follow-up stays open until it is marked done.`}
          label="What was discussed"
          confirmLabel="Save call"
          destructive={false}
          placeholder="e.g. No answer, will try again tomorrow"
          action={(note) => logPatientMessage({ patientId: followUp.patientId, followUpId: followUp.id, channel: "phone", purpose: "follow_up", body: note })}
          onClose={close}
        />
      </Dialog>
      <Dialog open={dialog === "cancel"} onOpenChange={openChange("cancel")}>
        <ReasonDialogContent
          title="Cancel follow-up"
          description="It leaves the list and stays in the patient's history with this reason."
          confirmLabel="Cancel follow-up"
          placeholder="e.g. Patient moved to another city"
          action={(reason) => cancelFollowUpAction(followUp.id, reason)}
          onClose={close}
        />
      </Dialog>
      <FollowUpFormDialog open={dialog === "edit"} onOpenChange={openChange("edit")} target={{ kind: "edit", followUp }} context={context} />
    </div>
  );
}
