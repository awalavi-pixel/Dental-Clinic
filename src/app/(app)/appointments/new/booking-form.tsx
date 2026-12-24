"use client";
import Link from "@/components/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { ExternalLink, TriangleAlert, UserPlus, Users } from "lucide-react";
import { Field, Form, SubmitButton, useActionForm } from "@/components/form";
import { Checkbox, Input, Select, Textarea } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { PatientPicker, type PickedPatient } from "@/components/patient-picker";
import { SlotPicker } from "@/components/slot-picker";
import { serverAnswer } from "@/components/server-answer";
import { Alert } from "@/components/alert";
import { APPOINTMENT_DURATIONS, appointmentSourceLabels } from "@/lib/labels";
import { formatClock, formatDate, formatDuration, minutesOfDay } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { bookAppointment, dentistDay } from "@/server/actions/appointments";
import type { DentistDay } from "@/server/services/appointments";

type Dentist = { id: string; fullName: string; accepting: boolean };
type Treatment = { id: string; name: string; durationMinutes: number | null; defaultDentistId: string | null };

export function BookingForm({
  dentists,
  treatments,
  hours,
  defaults,
  initialDay,
  today,
  nowMinutes,
  canCreatePatient,
}: {
  dentists: Dentist[];
  treatments: Treatment[];
  hours: { opening: string; closing: string; step: number };
  defaults: { patient: PickedPatient | null; dentistId: string; isDentistChosen: boolean; date: string; time: string; duration: number; followUpId: string | null; treatmentId: string | null; notes: string | null };
  initialDay: DentistDay;
  today: string;
  nowMinutes: number;
  canCreatePatient: boolean;
}) {
  const form = useActionForm(bookAppointment);
  const [mode, setMode] = useState<"existing" | "new">("existing");
  const [patient, setPatient] = useState<PickedPatient | null>(defaults.patient);
  const [dentistId, setDentistId] = useState(defaults.dentistId);
  const [isDentistChosen, setIsDentistChosen] = useState(defaults.isDentistChosen);
  const [date, setDate] = useState(defaults.date);
  const [time, setTime] = useState(defaults.time);
  const [duration, setDuration] = useState(defaults.duration);
  const [{ busy, closed }, setDay] = useState(initialDay);
  const [loadingDay, startLoading] = useTransition();
  const alertsRef = useRef<HTMLDivElement>(null);

  const duplicates = form.failureData?.duplicates ?? [];
  const outsideHours = !!form.failureData?.outsideHours;
  useEffect(() => {
    if (form.failureData) alertsRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [form.failureData]);

  const reloadDay = (nextDentist: string, nextDate: string) => {
    if (!nextDentist || !nextDate) return;
    startLoading(async () => {
      const day = await serverAnswer(dentistDay(nextDentist, nextDate));
      if (day) setDay(day);
    });
  };

  const selectDentist = (id: string) => {
    setDentistId(id);
    reloadDay(id, date);
  };

  /** Fills in how long the treatment usually takes and who does it, unless the dentist was chosen already. */
  const selectTreatment = (id: string) => {
    const treatment = treatments.find((t) => t.id === id);
    if (treatment?.durationMinutes) setDuration(treatment.durationMinutes);
    const usual = dentists.find((d) => d.id === treatment?.defaultDentistId && d.accepting);
    if (usual && !isDentistChosen) selectDentist(usual.id);
  };

  const durationOptions = APPOINTMENT_DURATIONS.includes(duration) ? APPOINTMENT_DURATIONS : [...APPOINTMENT_DURATIONS, duration].sort((a, b) => a - b);
  const timeClash = time && busy.find((b) => minutesOfDay(time) < minutesOfDay(b.end) && minutesOfDay(time) + duration > minutesOfDay(b.start));

  return (
    <Form onSubmit={form.onSubmit} noValidate className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <input type="hidden" name="patientMode" value={mode} />
      {defaults.followUpId && <input type="hidden" name="followUpId" value={defaults.followUpId} />}

      <div className="space-y-6">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Patient</CardTitle>
              <CardDescription>Search the patient, or register a new one with just a name and phone number.</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {canCreatePatient && (
              <div className="inline-flex rounded-lg border border-border bg-subtle p-0.5 text-[13px] font-medium">
                {(
                  [
                    ["existing", "Existing patient", Users],
                    ["new", "New patient", UserPlus],
                  ] as const
                ).map(([value, label, Icon]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setMode(value)}
                    className={cn("inline-flex h-8 items-center gap-1.5 rounded-md px-3 transition", mode === value ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground")}
                  >
                    <Icon className="size-3.5" /> {label}
                  </button>
                ))}
              </div>
            )}
            {mode === "existing" ? (
              <Field error={form.error("patientId")}>
                <PatientPicker name="patientId" value={patient} onChange={setPatient} autoFocus={!patient} />
              </Field>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Full name" htmlFor="newFullName" required error={form.error("newFullName")} className="sm:col-span-2">
                  <Input id="newFullName" name="newFullName" autoFocus autoComplete="off" />
                </Field>
                <Field label="Phone" htmlFor="newPhone" required error={form.error("newPhone")}>
                  <Input id="newPhone" name="newPhone" type="tel" placeholder="03xx-xxxxxxx" />
                </Field>
                <Field label="Gender" htmlFor="newGender" error={form.error("newGender")}>
                  <Select id="newGender" name="newGender" defaultValue="">
                    <option value="">Not specified</option>
                    <option value="female">Female</option>
                    <option value="male">Male</option>
                    <option value="other">Other</option>
                  </Select>
                </Field>
                <p className="text-xs text-muted-foreground sm:col-span-2">The full registration (medical history, address…) can be completed when the patient arrives.</p>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Details</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <Field label="Treatment" htmlFor="treatmentId" error={form.error("treatmentId")}>
              <Select id="treatmentId" name="treatmentId" defaultValue={defaults.treatmentId ?? ""} onChange={(e) => selectTreatment(e.target.value)}>
                <option value="">Consultation / not decided</option>
                {treatments.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Dentist" htmlFor="dentistId" required error={form.error("dentistId")}>
              <Select
                id="dentistId"
                name="dentistId"
                value={dentistId}
                onChange={(e) => {
                  setIsDentistChosen(true);
                  selectDentist(e.target.value);
                }}
              >
                {dentists.map((d) => (
                  <option key={d.id} value={d.id} disabled={!d.accepting}>
                    {d.fullName}
                    {d.accepting ? "" : " (not accepting appointments)"}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Booked via" htmlFor="source" error={form.error("source")}>
              <Select id="source" name="source" defaultValue={defaults.followUpId ? "follow_up" : "phone"}>
                {Object.entries(appointmentSourceLabels).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Duration" htmlFor="durationMinutes" required error={form.error("durationMinutes")}>
              <Select id="durationMinutes" name="durationMinutes" value={duration} onChange={(e) => setDuration(Number(e.target.value))}>
                {durationOptions.map((m) => (
                  <option key={m} value={m}>
                    {formatDuration(m)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Notes" htmlFor="notes" error={form.error("notes")} className="sm:col-span-2">
              <Textarea id="notes" name="notes" rows={3} defaultValue={defaults.notes ?? ""} placeholder="Reason for visit, special requests…" />
            </Field>
          </CardContent>
        </Card>
      </div>

      <div className="space-y-6">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Date & time</CardTitle>
              <CardDescription>
                Clinic hours {formatClock(hours.opening)} – {formatClock(hours.closing)}. Booked times are crossed out.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Date" htmlFor="date" required error={form.error("date")}>
                <Input
                  id="date"
                  name="date"
                  type="date"
                  min={today}
                  value={date}
                  onChange={(e) => {
                    setDate(e.target.value);
                    setTime("");
                    reloadDay(dentistId, e.target.value);
                  }}
                />
              </Field>
              <Field label="Time" htmlFor="time" required error={form.error("time")} hint="Pick a slot below or type a time">
                <Input id="time" name="time" type="time" step={300} value={time} onChange={(e) => setTime(e.target.value)} />
              </Field>
            </div>
            {closed && (
              // The key: a tick counts for the day it was given for, not for the next one that is chosen.
              <Alert key={closed} variant="warning" title={closed}>
                <label className="mt-1 flex items-center gap-2">
                  <Checkbox name="allowOutsideHours" /> Book this day anyway
                </label>
              </Alert>
            )}
            {date && (
              <SlotPicker
                opening={hours.opening}
                closing={hours.closing}
                step={hours.step}
                duration={duration}
                busy={busy}
                value={time}
                onChange={setTime}
                earliest={date === today ? nowMinutes : undefined}
                loading={loadingDay}
              />
            )}
            {timeClash && (
              <p className="text-xs text-danger">
                {formatClock(timeClash.start)} – {formatClock(timeClash.end)} is booked for {timeClash.patientName}.
              </p>
            )}
            {busy.length > 0 && (
              <div className="rounded-lg border border-border bg-subtle px-3 py-2.5">
                <p className="mb-1.5 text-xs font-medium text-muted-foreground">
                  Booked on {formatDate(date)} ({busy.length})
                </p>
                <ul className="space-y-1 text-[13px]">
                  {busy.map((b) => (
                    <li key={b.id} className="flex justify-between gap-3">
                      <span className="tabular-nums text-muted-foreground">
                        {formatClock(b.start)} – {formatClock(b.end)}
                      </span>
                      <span className="truncate">{b.patientName}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </CardContent>
        </Card>

        <div ref={alertsRef} className="space-y-3">
          {duplicates.length > 0 && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-50">
              <p className="flex items-center gap-2 text-[13px] font-semibold">
                <TriangleAlert className="size-4" /> This patient may already be registered
              </p>
              <ul className="mt-3 space-y-2">
                {duplicates.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
                    <span className="font-medium">{d.fullName}</span>
                    <span className="opacity-80">
                      {d.patientCode} · {d.phone} · {d.reasons.join(", ")}
                    </span>
                    <Button
                      size="xs"
                      variant="outline"
                      className="ml-auto"
                      onClick={() => {
                        setPatient({ id: d.id, fullName: d.fullName, patientCode: d.patientCode, phone: d.phone });
                        setMode("existing");
                      }}
                    >
                      Use this patient
                    </Button>
                    <Link href={`/patients/${d.id}`} target="_blank" className="inline-flex items-center gap-1 text-xs underline-offset-2 hover:underline">
                      Open <ExternalLink className="size-3" />
                    </Link>
                  </li>
                ))}
              </ul>
              {mode === "new" && (
                <label className="mt-3 flex items-center gap-2 text-[13px]">
                  <Checkbox name="confirmDuplicate" /> This is a different person — register as a new patient
                </label>
              )}
            </div>
          )}
          {outsideHours && !closed && (
            <Alert variant="warning" title="Outside clinic hours">
              <label className="mt-1 flex items-center gap-2">
                <Checkbox name="allowOutsideHours" /> Book this time anyway
              </label>
            </Alert>
          )}
        </div>

        <div className="flex items-center justify-end gap-2">
          <Button variant="outline" asChild>
            <Link href="/appointments">Cancel</Link>
          </Button>
          <SubmitButton size="lg" pending={form.pending} disabled={!!timeClash}>
            Book appointment
          </SubmitButton>
        </div>
      </div>
    </Form>
  );
}
