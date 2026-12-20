import Link from "next/link";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { cn } from "@/lib/utils";

export function Table({ className, ...props }: React.ComponentProps<"table">) {
  return (
    <div className="w-full overflow-x-auto">
      <table className={cn("w-full caption-bottom border-separate border-spacing-0 text-sm", className)} {...props} />
    </div>
  );
}

export function THead({ className, ...props }: React.ComponentProps<"thead">) {
  return <thead className={cn("[&_th]:border-b [&_th]:border-border [&_th]:bg-subtle", className)} {...props} />;
}

export function TBody({ className, ...props }: React.ComponentProps<"tbody">) {
  return <tbody className={cn("[&_tr:last-child_td]:border-0", className)} {...props} />;
}

export function TR({ className, ...props }: React.ComponentProps<"tr">) {
  return <tr className={cn("group transition-colors hover:bg-accent/50", className)} {...props} />;
}

export function TH({ className, ...props }: React.ComponentProps<"th">) {
  return (
    <th
      className={cn("h-10 whitespace-nowrap px-4 text-left align-middle text-xs font-medium text-muted-foreground first:pl-5 last:pr-5", className)}
      {...props}
    />
  );
}

export function TD({ className, ...props }: React.ComponentProps<"td">) {
  return <td className={cn("border-b border-border px-4 py-3 align-middle first:pl-5 last:pr-5", className)} {...props} />;
}

/** Column header that toggles ?sort=<key>&dir=asc|desc while keeping the other query params. */
export function SortableTH({
  label,
  sortKey,
  params,
  basePath,
  className,
}: {
  label: string;
  sortKey: string;
  params: Record<string, string | undefined>;
  basePath: string;
  className?: string;
}) {
  const active = params.sort === sortKey;
  const nextDir = active && params.dir === "asc" ? "desc" : "asc";
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v && k !== "page") query.set(k, v);
  query.set("sort", sortKey);
  query.set("dir", nextDir);
  const Icon = !active ? ArrowUpDown : params.dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <TH className={className}>
      <Link href={`${basePath}?${query}`} className={cn("inline-flex items-center gap-1 hover:text-foreground", active && "text-foreground")}>
        {label}
        <Icon className="size-3.5 opacity-70" />
      </Link>
    </TH>
  );
}
