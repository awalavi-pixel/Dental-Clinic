"use client";
import { Field, Form, SubmitButton, useActionForm } from "@/components/form";
import { Input } from "@/components/ui/input";
import { completeSetup } from "@/server/actions/auth";
import { PASSWORD_MIN_LENGTH } from "@/lib/auth/password-policy";

export function SetupForm() {
  const form = useActionForm(completeSetup);
  return (
    <Form onSubmit={form.onSubmit} className="mt-6 space-y-4" noValidate>
      <Field label="Setup token" htmlFor="setupToken" error={form.error("setupToken")} hint="The SETUP_TOKEN value from the server environment.">
        <Input id="setupToken" name="setupToken" type="password" autoComplete="off" required />
      </Field>
      <Field label="Full name" htmlFor="fullName" required error={form.error("fullName")}>
        <Input id="fullName" name="fullName" defaultValue="Dr. Abdullah Arfeen" required />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Qualification" htmlFor="qualification" error={form.error("qualification")}>
          <Input id="qualification" name="qualification" defaultValue="BDS, RDS" />
        </Field>
        <Field label="Specialization" htmlFor="specialization" error={form.error("specialization")}>
          <Input id="specialization" name="specialization" defaultValue="General Dentist" />
        </Field>
      </div>
      <input type="hidden" name="designation" value="Lead Dentist" />
      <Field label="Email (used to sign in)" htmlFor="email" required error={form.error("email")}>
        <Input id="email" name="email" type="email" autoComplete="username" required />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Password" htmlFor="password" required error={form.error("password")} hint={`${PASSWORD_MIN_LENGTH}+ characters, letters and numbers`}>
          <Input id="password" name="password" type="password" autoComplete="new-password" required />
        </Field>
        <Field label="Confirm password" htmlFor="confirm" required error={form.error("confirm")}>
          <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required />
        </Field>
      </div>
      <SubmitButton pending={form.pending} size="lg" className="w-full">
        Create owner account
      </SubmitButton>
    </Form>
  );
}
