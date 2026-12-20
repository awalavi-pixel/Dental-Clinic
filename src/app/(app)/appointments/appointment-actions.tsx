"use client";
import { useState, useTransition } from "react";
import { CalendarClock, CheckCheck, CircleCheck, DoorOpen, Ellipsis, RotateCcw, Stethoscope, UserX, X, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Checkbox, Input, Select, Textarea } from "@/components/ui/input";
import { Field, SubmitButton, useAction, useActionForm } from "@/components/form";
import { Alert } from "@/components/alert";
import { SlotPicker } from "@/components/slot-picker";
import { TRANSITIONS, type AppointmentStatus } from "@/lib/appointments";
import { APPOINTMENT_DURATIONS } from "@/lib/labels";
import { formatDuration } from "@/lib/dates";
import { busySlots, changeAppointmentStatusAction, rescheduleAppointmentAction } from "@/server/actions/appointments";
import type { BusySlot } from "@/server/services/appointments";

const ACTION_META: Record<AppointmentStatus, { label: string; icon: LucideIcon }> = {
  confirmed: { label: "Confirm", icon: CircleCheck },
  arrived: { label: "Check in", icon: DoorOpen },
  in_treatment: { label: "Start treatment", icon: Stethoscope },
  completed: { label: "Complete", icon: CheckCheck },
  cancelled: { label: "Cancel appointment", icon: X },
  no_show: { label: "Mark no-show", icon: UserX },
  scheduled: { label: "Reinstate", icon: RotateCcw },
};

export type RescheduleContext = {
  dentists: { id: string; fullName: string; accepting: boolean }[];
  hours: { opening: string; closing: string; step: number };
  today: string;
  nowMinutes: number;
};

type Props = {
  appointment: { id: string; status: AppointmentStatus; dentistId: string; date: string; time: string; durationMinutes: number; started: boolean; future: boolean };
  reschedule: RescheduleContext;
};

/** Which next steps make sense now (e.g. no check-in for a future day, no no-show before the start time). */
function availableTransitions(a: Props["appointment"]): AppointmentStatus[] {
  return TRANSITIONS[a.status].filter((next) => {
    if ((next === "arrived" || next === "in_treatment" || next === "completed") && a.future) return false;
    if (next === "no_show" && !a.started) return false;
    if (next === "scheduled" && a.started) return false;
    return true;
  });
}

/** Full action bar for the appointment page. */
export function AppointmentActionBar({ appointment, reschedule }: Props) {
  const [cancelOpen, setCancelOpen] = useState(false);
  const status = useAction(changeAppointmentStatusAction);
  const transitions = availableTransitions(appointment);
  const primary = transitions.filter((t) => t !== "cancelled" && t !== "no_show");
  const canReschedule = appointment.status === "scheduled" || appointment.status === "confirmed";

  return (
    <div className="flex flex-wrap items-center gap-2">
      {primary.map((next, i) => {
        const { label, icon: Icon } = ACTION_META[next];
        return (
          <Button key={next} variant={i === 0 ? "brand" : "outline"} size="sm" disabled={status.pending} onClick={() => status.execute(appointment.id, next)}>
            <Icon /> {label}
          </Button>
        );
      })}
      {canReschedule && <RescheduleDialog appointment={appointment} context={reschedule} />}
      {transitions.includes("no_show") && (
        <Button variant="outline" size="sm" disabled={status.pending} onClick={() => status.execute(appointment.id, "no_show")}>
          <UserX /> No-show
        </Button>
      )}
      {transitions.includes("cancelled") && (
        <Button variant="destructive-outline" size="sm" onClick={() => setCancelOpen(true)}>
          <X /> Cancel
        </Button>
      )}
      <CancelDialog appointmentId={appointment.id} open={cancelOpen} onOpenChange={setCancelOpen} />
    </div>
  );
}

/** Compact menu for table rows. */
export function AppointmentRowMenu({ appointment }: { appointment: Props["appointment"] }) {
  const [cancelOpen, setCancelOpen] = useState(false);
  const status = useAction(changeAppointmentStatusAction);
  const transitions = availableTransitions(appointment);
  if (!transitions.length) return null;
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label="Change status" disabled={status.pending}>
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          {transitions
            .filter((t) => t !== "cancelled")
            .map((next) => {
              const { label, icon: Icon } = ACTION_META[next];
              return (
                <DropdownMenuItem key={next} onSelect={() => status.execute(appointment.id, next)}>
                  <Icon /> {label}
                </DropdownMenuItem>
              );
            })}
          {transitions.includes("cancelled") && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem destructive onSelect={() => setCancelOpen(true)}>
                <X /> Cancel appointment
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <CancelDialog appointmentId={appointment.id} open={cancelOpen} onOpenChange={setCancelOpen} />
    </>
  );
}

function CancelDialog({ appointmentId, open, onOpenChange }: { appointmentId: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [reason, setReason] = useState("");
  const status = useAction(changeAppointmentStatusAction, { onSuccess: () => onOpenChange(false) });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Cancel appointment</DialogTitle>
          <DialogDescription>The time becomes free for other bookings and pending reminders are stopped.</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <Field label="Reason" htmlFor="cancel-reason" required>
            <Textarea id="cancel-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Patient asked to cancel by phone" autoFocus />
          </Field>
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Keep appointment
          </Button>
          <Button variant="destructive" disabled={!reason.trim() || status.pending} onClick={() => status.execute(appointmentId, "cancelled", reason)}>
            Cancel appointment
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RescheduleDialog({ appointment, context }: { appointment: Props["appointment"]; context: RescheduleContext }) {
  const [open, onOpenChange] = useState(false);
  const [dentistId, setDentistId] = useState(appointment.dentistId);
  const [date, setDate] = useState(appointment.date < context.today ? context.today : appointment.date);
  const [time, setTime] = useState(appointment.time);
  const [duration, setDuration] = useState(appointment.durationMinutes);
  const [busy, setBusy] = useState<BusySlot[] | null>(null);
  const [loading, startLoading] = useTransition();
  const form = useActionForm(rescheduleAppointmentAction.bind(null, appointment.id), { onSuccess: () => onOpenChange(false) });

  const load = (d: string, day: string) => startLoading(async () => setBusy(await busySlots(d, day, appointment.id)));
  const durations = APPOINTMENT_DURATIONS.includes(duration) ? APPOINTMENT_DURATIONS : [...APPOINTMENT_DURATIONS, duration].sort((a, b) => a - b);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) load(dentistId, date);
        onOpenChange(next);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <CalendarClock /> Reschedule
        </Button>
      </DialogTrigger>
      <DialogContent size="lg">
        <form onSubmit={form.onSubmit}>
          <DialogHeader>
            <DialogTitle>Reschedule appointment</DialogTitle>
            <DialogDescription>Reminders are rescheduled automatically. A confirmed appointment returns to “scheduled”.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-4">
              <Field label="Dentist" htmlFor="rs-dentist" className="sm:col-span-2" error={form.error("dentistId")}>
                <Select
                  id="rs-dentist"
                  name="dentistId"
                  value={dentistId}
                  onChange={(e) => {
                    setDentistId(e.target.value);
                    load(e.target.value, date);
                  }}
                >
                  {context.dentists.map((d) => (
                    <option key={d.id} value={d.id} disabled={!d.accepting}>
                      {d.fullName}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Date" htmlFor="rs-date" error={form.error("date")}>
                <Input
                  id="rs-date"
                  name="date"
                  type="date"
                  min={context.today}
                  value={date}
                  onChange={(e) => {
                    setDate(e.target.value);
                    setTime("");
                    if (e.target.value) load(dentistId, e.target.value);
                  }}
                />
              </Field>
              <Field label="Duration" htmlFor="rs-duration" error={form.error("durationMinutes")}>
                <Select id="rs-duration" name="durationMinutes" value={duration} onChange={(e) => setDuration(Number(e.target.value))}>
                  {durations.map((m) => (
                    <option key={m} value={m}>
                      {formatDuration(m)}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <Field label="Time" htmlFor="rs-time" error={form.error("time")}>
              <Input id="rs-time" name="time" type="time" step={300} value={time} onChange={(e) => setTime(e.target.value)} className="w-40" />
            </Field>
            {date && (
              <SlotPicker
                opening={context.hours.opening}
                closing={context.hours.closing}
                step={context.hours.step}
                duration={duration}
                busy={busy ?? []}
                value={time}
                onChange={setTime}
                earliest={date === context.today ? context.nowMinutes : undefined}
                loading={loading || busy === null}
              />
            )}
            {form.failureData?.outsideHours && (
              <Alert variant="warning" title="Outside clinic hours">
                <label className="mt-1 flex items-center gap-2">
                  <Checkbox name="allowOutsideHours" /> Reschedule to this time anyway
                </label>
              </Alert>
            )}
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Close
            </Button>
            <SubmitButton pending={form.pending} disabled={!time}>
              Save new time
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
