"use client";
import { Field, FormSection, useActionForm } from "@/components/form";
import { Checkbox, Input, Select } from "@/components/ui/input";
import { commChannelLabels } from "@/lib/labels";
import { formatLeadTime, REMINDER_CHANNELS, REMINDER_OFFSETS, type ReminderChannel } from "@/lib/settings";
import { updateRemindersAction } from "@/server/actions/settings";
import type { MessagingStatus } from "@/server/messaging";
import { CheckGroup, SettingsForm } from "../settings-form";

type Defaults = { remindersEnabled: boolean; reminderChannel: ReminderChannel; reminderOffsetsMinutes: number[] };

export function RemindersForm({ defaults, status }: { defaults: Defaults; status: MessagingStatus }) {
  const form = useActionForm(updateRemindersAction);
  const canSend = status.whatsapp || status.sms;
  const other = defaults.reminderOffsetsMinutes.find((minutes) => !REMINDER_OFFSETS.includes(minutes));
  return (
    <SettingsForm form={form}>
      <FormSection title="Automatic reminders" description="Sent to the patient before every scheduled or confirmed appointment, without anyone pressing a button.">
        <label className="flex items-start gap-2.5 text-[13px] sm:col-span-2">
          {/* Always possible to switch off; switching on needs a provider that can send. */}
          <Checkbox className="mt-0.5" name="remindersEnabled" defaultChecked={defaults.remindersEnabled} disabled={!canSend && !defaults.remindersEnabled} />
          <span>
            <span className="font-medium">Send reminders automatically</span>
            <span className="block text-xs text-muted-foreground">
              {canSend
                ? "Changes also apply to appointments already booked."
                : "Not available yet: neither WhatsApp nor SMS sending is set up on the server (README, Reminders). Staff can send each reminder from their own WhatsApp on the appointment's page."}
            </span>
          </span>
        </label>
        <Field
          label="Send by"
          htmlFor="reminderChannel"
          required
          error={form.error("reminderChannel")}
          hint="WhatsApp sends the message approved in WhatsApp Manager; SMS sends the text below."
          className="sm:col-span-2"
        >
          <Select id="reminderChannel" name="reminderChannel" defaultValue={defaults.reminderChannel}>
            {REMINDER_CHANNELS.map((c) => (
              <option key={c} value={c}>
                {commChannelLabels[c]}
                {status[c] ? "" : " (not set up)"}
              </option>
            ))}
          </Select>
        </Field>
        <CheckGroup
          name="reminderOffsetsMinutes"
          label="How long before the appointment"
          options={REMINDER_OFFSETS.map((minutes) => ({ value: minutes, label: formatLeadTime(minutes) }))}
          defaultValue={defaults.reminderOffsetsMinutes}
          error={form.error("reminderOffsetsMinutes")}
          className="sm:col-span-2"
        />
        <Field
          label="Another time, in hours before"
          htmlFor="otherReminderHours"
          error={form.error("otherReminderHours")}
          hint="Such as 3, 1.5, or 72 for three days. Leave it empty if the times above are enough."
          className="sm:col-span-2"
        >
          <Input id="otherReminderHours" name="otherReminderHours" inputMode="decimal" defaultValue={other === undefined ? "" : other / 60} className="w-32" />
        </Field>
      </FormSection>
    </SettingsForm>
  );
}
