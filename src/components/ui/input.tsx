"use client";
import { createContext, useContext } from "react";
import { cn } from "@/lib/utils";
import { useEarlyChange } from "./early-change";

/** What a Field tells the input inside it: whether its value was refused, and which text explains it. */
export const FieldContext = createContext<Pick<React.AriaAttributes, "aria-invalid" | "aria-describedby">>({});

export const fieldBase =
  "w-full min-w-0 rounded-lg border border-input bg-card px-3 text-sm text-foreground shadow-xs transition-[border-color,box-shadow] placeholder:text-muted-foreground/70 focus-visible:border-brand focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-brand/20 disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-danger aria-invalid:ring-danger/15";

export function Input({ className, type = "text", ...props }: React.ComponentProps<"input">) {
  return <input ref={useEarlyChange()} type={type} data-slot="input" className={cn(fieldBase, "h-9 py-1", className)} {...useContext(FieldContext)} {...props} />;
}

export function FileInput({ className, ...props }: Omit<React.ComponentProps<"input">, "type">) {
  return (
    <input
      ref={useEarlyChange()}
      type="file"
      data-slot="input"
      className={cn(
        fieldBase,
        "h-9 cursor-pointer py-1 pl-1 text-[13px] text-muted-foreground file:mr-3 file:h-7 file:cursor-pointer file:rounded-md file:border-0 file:bg-accent file:px-3 file:text-[13px] file:font-medium file:text-foreground",
        className,
      )}
      {...useContext(FieldContext)}
      {...props}
    />
  );
}

export function Textarea({ className, rows = 3, ...props }: React.ComponentProps<"textarea">) {
  return <textarea ref={useEarlyChange()} rows={rows} data-slot="textarea" className={cn(fieldBase, "min-h-16 py-2 leading-relaxed", className)} {...useContext(FieldContext)} {...props} />;
}

export function Select({ className, children, ...props }: React.ComponentProps<"select">) {
  return (
    <div className="relative">
      <select
        ref={useEarlyChange()}
        data-slot="select"
        className={cn(fieldBase, "h-9 cursor-pointer appearance-none py-1 pr-8", className)}
        {...useContext(FieldContext)}
        {...props}
      >
        {children}
      </select>
      <svg
        aria-hidden
        viewBox="0 0 16 16"
        className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
      >
        <path d="M4.5 6.5 8 10l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  );
}

export function Checkbox({ className, ...props }: Omit<React.ComponentProps<"input">, "type">) {
  return (
    <input
      ref={useEarlyChange()}
      type="checkbox"
      className={cn("size-4 shrink-0 cursor-pointer rounded border-input accent-[var(--brand)]", className)}
      {...props}
    />
  );
}

export function Label({ className, ...props }: React.ComponentProps<"label">) {
  return <label className={cn("text-[13px] font-medium text-foreground", className)} {...props} />;
}
