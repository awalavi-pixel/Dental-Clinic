import { cn, hueFor, initials } from "@/lib/utils";

export function Avatar({ name, size = "md", className }: { name: string; size?: "xs" | "sm" | "md" | "lg" | "xl"; className?: string }) {
  const sizes = { xs: "size-6 text-[10px]", sm: "size-8 text-xs", md: "size-9 text-[13px]", lg: "size-12 text-base", xl: "size-16 text-xl" };
  const hue = hueFor(name);
  return (
    <span
      aria-hidden
      className={cn(
        "inline-grid shrink-0 place-items-center rounded-full font-semibold tracking-tight",
        "bg-[hsl(var(--avatar-hue)_55%_92%)] text-[hsl(var(--avatar-hue)_45%_32%)] dark:bg-[hsl(var(--avatar-hue)_35%_22%)] dark:text-[hsl(var(--avatar-hue)_60%_80%)]",
        sizes[size],
        className,
      )}
      style={{ "--avatar-hue": hue } as React.CSSProperties}
    >
      {initials(name)}
    </span>
  );
}
