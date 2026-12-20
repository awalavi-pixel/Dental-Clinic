"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { LoaderCircle, Search, X } from "lucide-react";
import { Input, Select } from "./ui/input";
import { cn } from "@/lib/utils";

function useUpdateParams() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();
  const update = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(changes)) {
      if (v === null || v === "") next.delete(k);
      else next.set(k, v);
    }
    next.delete("page");
    const qs = next.toString();
    startTransition(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
  };
  return { params, update, pending };
}

/** Debounced search box bound to a query-string parameter (default `q`). */
export function SearchParamInput({ name = "q", placeholder, className, autoFocus }: { name?: string; placeholder: string; className?: string; autoFocus?: boolean }) {
  const { params, update, pending } = useUpdateParams();
  const [value, setValue] = useState(params.get(name) ?? "");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <div className={cn("relative w-full sm:max-w-sm", className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        type="search"
        value={value}
        autoFocus={autoFocus}
        placeholder={placeholder}
        aria-label={placeholder}
        className="pl-9 pr-9 [&::-webkit-search-cancel-button]:hidden"
        onChange={(e) => {
          const v = e.target.value;
          setValue(v);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => update({ [name]: v.trim() || null }), 300);
        }}
      />
      {pending ? (
        <LoaderCircle className="absolute right-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />
      ) : value ? (
        <button
          type="button"
          aria-label="Clear search"
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
          onClick={() => {
            setValue("");
            update({ [name]: null });
          }}
        >
          <X className="size-3.5" />
        </button>
      ) : null}
    </div>
  );
}

export function SelectParam({
  name,
  options,
  placeholder,
  className,
}: {
  name: string;
  options: { value: string; label: string }[];
  placeholder: string;
  className?: string;
}) {
  const { params, update } = useUpdateParams();
  return (
    <div className={cn("w-full sm:w-44", className)}>
      <Select aria-label={placeholder} value={params.get(name) ?? ""} onChange={(e) => update({ [name]: e.target.value || null })}>
        <option value="">{placeholder}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </Select>
    </div>
  );
}

export function DateParam({ name, label, className }: { name: string; label: string; className?: string }) {
  const { params, update } = useUpdateParams();
  return (
    <label className={cn("flex items-center gap-2 text-[13px] text-muted-foreground", className)}>
      <span className="shrink-0">{label}</span>
      <Input type="date" className="w-[150px]" value={params.get(name) ?? ""} onChange={(e) => update({ [name]: e.target.value || null })} />
    </label>
  );
}

export function ClearFilters({ keys }: { keys: string[] }) {
  const { params, update } = useUpdateParams();
  if (!keys.some((k) => params.get(k))) return null;
  return (
    <button
      type="button"
      onClick={() => update(Object.fromEntries(keys.map((k) => [k, null])))}
      className="inline-flex h-9 items-center gap-1 rounded-lg px-2 text-[13px] text-muted-foreground hover:bg-accent hover:text-foreground"
    >
      <X className="size-3.5" /> Clear filters
    </button>
  );
}
