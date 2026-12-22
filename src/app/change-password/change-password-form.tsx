"use client";
import { Field, Form, SubmitButton, useActionForm } from "@/components/form";
import { Input } from "@/components/ui/input";
import { changePassword } from "@/server/actions/auth";
import { PASSWORD_MIN_LENGTH } from "@/lib/auth/password-policy";

export function ChangePasswordForm() {
  const form = useActionForm(changePassword);
  return (
    <Form onSubmit={form.onSubmit} className="mt-6 space-y-4" noValidate>
      <Field label="Current password" htmlFor="current" error={form.error("current")}>
        <Input id="current" name="current" type="password" autoComplete="current-password" required />
      </Field>
      <Field label="New password" htmlFor="password" error={form.error("password")} hint={`${PASSWORD_MIN_LENGTH}+ characters with letters and numbers`}>
        <Input id="password" name="password" type="password" autoComplete="new-password" required />
      </Field>
      <Field label="Confirm new password" htmlFor="confirm" error={form.error("confirm")}>
        <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required />
      </Field>
      <SubmitButton pending={form.pending} size="lg" className="w-full">
        Update password
      </SubmitButton>
    </Form>
  );
}
