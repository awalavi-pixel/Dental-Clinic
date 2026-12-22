"use client";
import { Form, SubmitButton, type useActionForm } from "@/components/form";
import { Checkbox } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** A card of settings that is saved on its own. */
export function SettingsForm({ form, children, className }: { form: ReturnType<typeof useActionForm>; children: React.ReactNode; className?: string }) {
  return (
    <Form noValidate onSubmit={form.onSubmit} className={cn("overflow-hidden rounded-xl border border-border bg-card shadow-card", className)}>
      <div className="p-5 sm:p-6">{children}</div>
      <div className="flex justify-end border-t border-border bg-subtle/60 px-5 py-3 sm:px-6">
        <SubmitButton pending={form.pending} variant="brand">
          Save
        </SubmitButton>
      </div>
    </Form>
  );
}

export type CheckOption = { value: string | number; label: string; hint?: React.ReactNode };

/** Several choices under one name; the server reads them as a list. */
export function CheckGroup({
  name,
  label,
  options,
  defaultValue,
  error,
  className,
  columns = "grid-cols-2 sm:grid-cols-3",
}: {
  name: string;
  label: string;
  options: CheckOption[];
  defaultValue: readonly (string | number)[];
  error?: string;
  className?: string;
  columns?: string;
}) {
  return (
    <fieldset className={cn("min-w-0", className)}>
      <legend className="mb-2 text-[13px] font-medium">{label}</legend>
      <div className={cn("grid gap-x-4 gap-y-2.5", columns)}>
        {options.map((o) => (
          <label key={o.value} className="flex items-start gap-2.5 text-[13px]">
            <Checkbox className="mt-0.5" name={name} value={o.value} defaultChecked={defaultValue.includes(o.value)} />
            <span className="min-w-0">
              {o.label}
              {o.hint && <span className="mt-0.5 block text-xs text-muted-foreground">{o.hint}</span>}
            </span>
          </label>
        ))}
      </div>
      {error && (
        <p className="mt-2 text-xs text-danger" role="alert">
          {error}
        </p>
      )}
    </fieldset>
  );
}
