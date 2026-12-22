"use client";
import { Field, FormSection, useActionForm } from "@/components/form";
import { Input } from "@/components/ui/input";
import { updateSessionsAction } from "@/server/actions/settings";
import { SettingsForm } from "../settings-form";

export function SessionsForm({ defaults }: { defaults: { sessionIdleMinutes: number; sessionMaxHours: number } }) {
  const form = useActionForm(updateSessionsAction);
  return (
    <SettingsForm form={form}>
      <FormSection title="Automatic sign-out" description="Protects patient records on a computer that was left on.">
        <Field label="After minutes without use" htmlFor="sessionIdleMinutes" required error={form.error("sessionIdleMinutes")} hint="Applies at once, also to people signed in now.">
          <Input id="sessionIdleMinutes" name="sessionIdleMinutes" type="number" inputMode="numeric" min={5} max={480} defaultValue={defaults.sessionIdleMinutes} />
        </Field>
        <Field label="In any case after hours" htmlFor="sessionMaxHours" required error={form.error("sessionMaxHours")} hint="Counted from signing in, from the next sign-in on.">
          <Input id="sessionMaxHours" name="sessionMaxHours" type="number" inputMode="numeric" min={1} max={24} defaultValue={defaults.sessionMaxHours} />
        </Field>
      </FormSection>
    </SettingsForm>
  );
}
