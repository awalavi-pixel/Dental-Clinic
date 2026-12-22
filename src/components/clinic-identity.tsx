import { Clock, MapPin, Phone, type LucideIcon } from "lucide-react";
import { formatClock } from "@/lib/dates";
import { cn } from "@/lib/utils";
import type { ClinicSettings } from "@/server/services/settings";

/** The clinic's name as its design writes it on dark backgrounds: the first word white, the rest blue. */
export function ClinicName({ name }: { name: string }) {
  const [first, ...rest] = name.split(" ");
  return (
    <>
      {first} <span className="bg-linear-to-r from-[#5c8dff] to-[#5ac8fa] bg-clip-text text-transparent">{rest.join(" ")}</span>
    </>
  );
}

/** Address, telephone and opening hours on one line, for dark backgrounds. */
export function ClinicContact({ settings, className }: { settings: ClinicSettings; className?: string }) {
  const facts: [LucideIcon, string][] = [
    [MapPin, [settings.address, settings.city].filter(Boolean).join(", ")],
    [Phone, settings.phone],
    [Clock, `${formatClock(settings.openingTime)} – ${formatClock(settings.closingTime)}`],
  ];
  return (
    <ul className={cn("flex flex-wrap gap-x-6 gap-y-2 text-[13px] text-white/75", className)}>
      {facts.map(([Icon, fact]) => (
        <li key={fact} className="flex items-center gap-2">
          <Icon className="size-4 shrink-0 text-white/55" /> {fact}
        </li>
      ))}
    </ul>
  );
}
