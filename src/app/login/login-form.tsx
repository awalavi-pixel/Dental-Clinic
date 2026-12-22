"use client";
import { Field, Form, SubmitButton, useActionForm } from "@/components/form";
import { Input } from "@/components/ui/input";
import { signIn } from "@/server/actions/auth";

export function LoginForm({ next }: { next?: string }) {
  const form = useActionForm(signIn, { toastError: false });
  return (
    <Form onSubmit={form.onSubmit} className="mt-8 space-y-4" noValidate>
      <input type="hidden" name="next" value={next ?? ""} />
      <Field label="Email" htmlFor="email" error={form.error("email")}>
        <Input id="email" name="email" type="email" autoComplete="username" autoFocus required className="h-10" />
      </Field>
      <Field label="Password" htmlFor="password" error={form.error("password")}>
        <Input id="password" name="password" type="password" autoComplete="current-password" required className="h-10" />
      </Field>
      {form.formError && !form.error("email") && !form.error("password") && (
        <p className="rounded-lg bg-danger/10 px-3 py-2 text-[13px] text-danger" role="alert">
          {form.formError}
        </p>
      )}
      <SubmitButton pending={form.pending} size="lg" className="w-full">
        Sign in
      </SubmitButton>
    </Form>
  );
}
