"use client";
import Link from "@/components/link";
import { Field, FormSection, useActionForm } from "@/components/form";
import { Input, Select } from "@/components/ui/input";
import { formatDuration, WEEK_FROM_MONDAY, WEEKDAYS } from "@/lib/dates";
import { APPOINTMENT_DURATIONS } from "@/lib/labels";
import { SLOT_STEPS } from "@/lib/settings";
import { updateHoursAction } from "@/server/actions/settings";
import { CheckGroup, SettingsForm } from "../settings-form";

type Defaults = {
  openingTime: string;
  closingTime: string;
  workingDays: number[];
  slotMinutes: number;
  defaultAppointmentMinutes: number;
  inactivePatientMonths: number;
};

export function HoursForm({ defaults, timezone }: { defaults: Defaults; timezone: string }) {
  const form = useActionForm(updateHoursAction);
  return (
    <SettingsForm form={form}>
      <FormSection title="Opening hours" description={`Shown in the sidebar and on the sign-in screen. Times are in the clinic's time zone, ${timezone.replace("_", " ")}.`}>
        <Field label="Opens" htmlFor="openingTime" required error={form.error("openingTime")}>
          <Input id="openingTime" name="openingTime" type="time" defaultValue={defaults.openingTime.slice(0, 5)} />
        </Field>
        <Field label="Closes" htmlFor="closingTime" required error={form.error("closingTime")}>
          <Input id="closingTime" name="closingTime" type="time" defaultValue={defaults.closingTime.slice(0, 5)} />
        </Field>
        <CheckGroup
          name="workingDays"
          label="Working days"
          options={WEEK_FROM_MONDAY.map((day) => ({ value: day, label: WEEKDAYS[day] }))}
          defaultValue={defaults.workingDays}
          error={form.error("workingDays")}
          className="sm:col-span-2"
        />
        <p className="text-[13px] text-muted-foreground sm:col-span-2">
          Public holidays and dentists&apos; leave are entered under{" "}
          <Link href="/calendar/days-off" className="font-medium text-brand hover:underline">
            Calendar → Days off
          </Link>
          .
        </p>
      </FormSection>
      <FormSection title="Booking" description="Staff can choose another length for each appointment.">
        <Field label="Times are offered every" htmlFor="slotMinutes" required error={form.error("slotMinutes")}>
          <Select id="slotMinutes" name="slotMinutes" defaultValue={defaults.slotMinutes}>
            {SLOT_STEPS.map((n) => (
              <option key={n} value={n}>
                {formatDuration(n)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Usual appointment length" htmlFor="defaultAppointmentMinutes" required error={form.error("defaultAppointmentMinutes")} hint="Used when the treatment has no length of its own.">
          <Select id="defaultAppointmentMinutes" name="defaultAppointmentMinutes" defaultValue={defaults.defaultAppointmentMinutes}>
            {APPOINTMENT_DURATIONS.map((n) => (
              <option key={n} value={n}>
                {formatDuration(n)}
              </option>
            ))}
          </Select>
        </Field>
      </FormSection>
      <FormSection title="Patients not seen for a while" description="They come up for a call under Follow-ups → Recall, and count as inactive in the patient list and the patient report.">
        <Field label="Months without a visit" htmlFor="inactivePatientMonths" required error={form.error("inactivePatientMonths")}>
          <Input id="inactivePatientMonths" name="inactivePatientMonths" type="number" inputMode="numeric" min={1} max={60} defaultValue={defaults.inactivePatientMonths} />
        </Field>
      </FormSection>
    </SettingsForm>
  );
}
