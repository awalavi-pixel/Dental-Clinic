"use client";
import { useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { LoaderCircle } from "lucide-react";
import type { ActionResult, FieldErrors } from "@/lib/action-result";
import { cn } from "@/lib/utils";
import { serverAnswer } from "./server-answer";
import { Button, type ButtonProps } from "./ui/button";
import { FieldContext, Label } from "./ui/input";

type Options<T> = {
  onSuccess?: (result: { ok: true; message?: string; data?: T }) => void;
  /** Show the action's success message as a toast (default true). */
  toastSuccess?: boolean;
  /** Show why the action failed as a toast (default true). Turn off where the form itself shows `formError`. */
  toastError?: boolean;
};

/**
 * Submits input to a server action and keeps what staff typed when validation fails. Field errors
 * are exposed through `error(path)`, keyed by field name or dotted path ("procedures.0.unitPrice").
 * Every attempt to save the same entry carries the same submission number, by which the server refuses to
 * save it twice (services/submissions.ts).
 */
export function useSubmit<I, T = undefined>(action: (input: I, submissionId: string) => Promise<ActionResult<T>>, options: Options<T> = {}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const submissionId = useRef<string>(undefined);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [failureData, setFailureData] = useState<T | null>(null);

  function submit(input: I) {
    startTransition(async () => {
      submissionId.current ??= crypto.randomUUID();
      const result = await serverAnswer(action(input, submissionId.current));
      if (!result) return;
      if (result.ok) {
        submissionId.current = undefined;
        setFieldErrors({});
        setFormError(null);
        setFailureData(null);
        if (result.message && options.toastSuccess !== false) toast.success(result.message);
        options.onSuccess?.(result);
      } else {
        setFieldErrors(result.fieldErrors ?? {});
        setFormError(result.error);
        setFailureData(result.data ?? null);
        if (options.toastError !== false) toast.error(result.error);
        if (!result.fieldErrors) router.refresh(); // refused for what is on record, not for what was typed: show it as it is now
      }
    });
  }

  return {
    pending,
    formError,
    /** Structured data a failed action returned (e.g. possible duplicate patients). */
    failureData,
    error: (path: string) => fieldErrors[path]?.[0],
    submit,
  };
}

/** useSubmit for a plain <form>: submits its FormData without React's automatic form reset. */
export function useActionForm<T = undefined>(action: (formData: FormData, submissionId: string) => Promise<ActionResult<T>>, options: Options<T> = {}) {
  const form = useSubmit(action, options);
  return {
    ...form,
    onSubmit: (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      form.submit(new FormData(event.currentTarget));
    },
  };
}

/** Runs a server action with arbitrary (serialisable) arguments, with toasts and pending state. */
export function useAction<A extends unknown[], T = undefined>(
  action: (...args: A) => Promise<ActionResult<T>>,
  options: Options<T> = {},
) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const execute = (...args: A) =>
    startTransition(async () => {
      const result = await serverAnswer(action(...args));
      if (!result) return;
      if (result.ok) {
        if (result.message && options.toastSuccess !== false) toast.success(result.message);
        options.onSuccess?.(result);
      } else {
        toast.error(result.error);
        router.refresh();
      }
    });
  return { pending, execute };
}

/**
 * A form handled by its onSubmit. Until the page's JavaScript runs, the browser submits a form itself, by default
 * with every field in the address: posting keeps passwords and patient details out of URLs, history and logs.
 */
export function Form(props: React.ComponentProps<"form">) {
  // eslint-disable-next-line no-restricted-syntax -- the one place that writes the element
  return <form method="post" {...props} />;
}

export function Field({
  label,
  htmlFor,
  error,
  hint,
  required,
  className,
  children,
}: {
  label?: React.ReactNode;
  htmlFor?: string;
  error?: string;
  hint?: React.ReactNode;
  required?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const messageId = useId();
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      {label && (
        <Label htmlFor={htmlFor}>
          {label}
          {required && <span className="ml-0.5 text-danger">*</span>}
        </Label>
      )}
      <FieldContext value={{ "aria-invalid": error ? true : undefined, "aria-describedby": error || hint ? messageId : undefined }}>{children}</FieldContext>
      {error ? (
        <p id={messageId} className="text-xs text-danger" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p id={messageId} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function SubmitButton({ pending, disabled, children, className, ...props }: ButtonProps & { pending: boolean }) {
  return (
    <Button type="submit" disabled={pending || disabled} className={className} {...props}>
      {pending && <LoaderCircle className="animate-spin" />}
      {children}
    </Button>
  );
}

export function FormSection({ id, title, description, children }: { id?: string; title: string; description?: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-20 grid gap-x-8 gap-y-4 border-b border-border py-6 first:pt-0 last:border-0 last:pb-0 lg:grid-cols-[220px_1fr]">
      <div>
        <h2 className="text-sm font-semibold">{title}</h2>
        {description && <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{description}</p>}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </section>
  );
}
