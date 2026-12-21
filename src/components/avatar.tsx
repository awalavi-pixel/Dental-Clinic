import { cn, hueFor, initials } from "@/lib/utils";

export function Avatar({ name, size = "md", photo, className }: { name: string; size?: "xs" | "sm" | "md" | "lg" | "xl"; photo?: string | null; className?: string }) {
  const sizes = { xs: "size-6 text-[10px]", sm: "size-8 text-xs", md: "size-9 text-[13px]", lg: "size-12 text-base", xl: "size-16 text-xl" };
  if (photo) {
    // eslint-disable-next-line @next/next/no-img-element -- private files: next/image would keep copies in its cache, outside the permission check
    return <img src={photo} alt="" aria-hidden className={cn("shrink-0 rounded-full bg-subtle object-cover", sizes[size], className)} />;
  }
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
