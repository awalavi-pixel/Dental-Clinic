"use client";
import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Field, Form, SubmitButton, useAction, useActionForm } from "@/components/form";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input, Select } from "@/components/ui/input";
import { formatRange } from "@/lib/dates";
import { describeDayOff, type DayOff } from "@/lib/days-off";
import { removeDayOffAction, saveDayOffAction } from "@/server/actions/days-off";

type Dentist = { id: string; fullName: string };

/** Enters days off, or changes the ones given. */
export function DayOffEditor({ dentists, dayOff }: { dentists: Dentist[]; dayOff?: DayOff }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {dayOff ? (
          <Button variant="ghost" size="icon-sm" aria-label={`Change ${dayOff.reason}, ${formatRange(dayOff)}`}>
            <Pencil />
          </Button>
        ) : (
          <Button variant="brand">
            <Plus /> Add days off
          </Button>
        )}
      </DialogTrigger>
      <DialogContent size="md">
        <DayOffForm dentists={dentists} dayOff={dayOff} onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

function DayOffForm({ dentists, dayOff, onDone }: { dentists: Dentist[]; dayOff?: DayOff; onDone: () => void }) {
  const form = useActionForm(saveDayOffAction.bind(null, dayOff?.id ?? null), { onSuccess: onDone });
  const [from, setFrom] = useState(dayOff?.from ?? "");
  const [to, setTo] = useState(dayOff?.to ?? "");
  // Someone who has left the clinic since is no longer among the dentists to choose from.
  const people = dayOff?.dentistId && !dentists.some((d) => d.id === dayOff.dentistId) ? [...dentists, { id: dayOff.dentistId, fullName: dayOff.dentistName! }] : dentists;
  return (
    <Form onSubmit={form.onSubmit} noValidate>
      <DialogHeader>
        <DialogTitle>{dayOff ? "Change days off" : "Add days off"}</DialogTitle>
        <DialogDescription>Appointments already booked on these days stay in the calendar until someone moves them.</DialogDescription>
      </DialogHeader>
      <DialogBody className="grid gap-4 sm:grid-cols-2">
        <Field label="Who" htmlFor="off-who" required error={form.error("who")} className="sm:col-span-2">
          <Select id="off-who" name="who" defaultValue={dayOff ? (dayOff.dentistId ?? "clinic") : ""}>
            <option value="" disabled>
              Choose…
            </option>
            <option value="clinic">The whole clinic is closed</option>
            {people.map((d) => (
              <option key={d.id} value={d.id}>
                {d.fullName} is away
              </option>
            ))}
          </Select>
        </Field>
        <Field label="First day" htmlFor="off-from" required error={form.error("from")}>
          <Input
            id="off-from"
            name="from"
            type="date"
            value={from}
            onChange={(e) => {
              setFrom(e.target.value);
              if (to < e.target.value) setTo(e.target.value);
            }}
          />
        </Field>
        <Field label="Last day" htmlFor="off-to" required error={form.error("to")}>
          <Input id="off-to" name="to" type="date" min={from} value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
        <Field label="Reason" htmlFor="off-reason" required error={form.error("reason")} hint="Staff see it in the calendar and when they book" className="sm:col-span-2">
          <Input id="off-reason" name="reason" defaultValue={dayOff?.reason} placeholder="e.g. Eid-ul-Fitr, annual leave" />
        </Field>
      </DialogBody>
      <DialogFooter>
        <Button variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <SubmitButton variant="brand" pending={form.pending}>
          {dayOff ? "Save changes" : "Add days off"}
        </SubmitButton>
      </DialogFooter>
    </Form>
  );
}

export function RemoveDayOffButton({ dayOff }: { dayOff: DayOff }) {
  const remove = useAction(removeDayOffAction);
  return (
    <ConfirmDialog
      title="Remove these days off?"
      description={`${describeDayOff(dayOff)} Once removed, these days can be booked like any other.`}
      confirmLabel="Remove"
      destructive
      onConfirm={() => remove.execute(dayOff.id)}
    >
      <Button variant="ghost" size="icon-sm" aria-label={`Remove ${dayOff.reason}, ${formatRange(dayOff)}`} disabled={remove.pending}>
        <Trash2 />
      </Button>
    </ConfirmDialog>
  );
}
