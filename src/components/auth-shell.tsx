import { Clock, MapPin, Phone } from "lucide-react";
import { HeroTooth } from "./hero-tooth";
import { Logo } from "./brand";
import { formatClock } from "@/lib/dates";
import { fullAddress, logoUrl } from "@/lib/settings";
import type { ClinicSettings } from "@/server/services/settings";

/** Two-column frame for the sign-in and setup screens. */
export function AuthShell({ settings, children }: { settings: ClinicSettings; children: React.ReactNode }) {
  const [first, ...rest] = settings.name.split(" ");
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <div className="relative hidden overflow-hidden bg-[#0a1424] text-white lg:flex lg:flex-col">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_50%_at_70%_30%,rgba(59,130,246,0.25),transparent_70%)]" />
        <div className="pointer-events-none absolute -right-32 top-0 h-full w-[60%] rotate-12 bg-[linear-gradient(90deg,transparent,rgba(96,165,250,0.07),transparent)]" />
        <div className="relative px-12 pt-10">
          <div className="dark">
            <Logo name={settings.name} src={logoUrl(settings)} />
          </div>
        </div>
        <div className="relative mx-auto mt-6 w-full max-w-[460px] px-10">
          <HeroTooth />
        </div>
        <div className="relative mt-auto px-12 pb-12">
          <p className="text-4xl font-bold leading-tight tracking-tight">
            {first} <span className="text-[#4b8ef7]">{rest.join(" ")}</span>
          </p>
          {settings.tagline && <p className="mt-2 text-lg text-white/70">{settings.tagline}</p>}
          {settings.facilities.length > 0 && (
            <ul className="mt-5 flex flex-wrap gap-2" aria-label="Facilities">
              {settings.facilities.map((facility) => (
                <li key={facility} className="rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs text-white/75">
                  {facility}
                </li>
              ))}
            </ul>
          )}
          <div className="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-[13px] text-white/70">
            <span className="inline-flex items-center gap-2">
              <MapPin className="size-4 shrink-0" /> {fullAddress(settings)}
            </span>
            <span className="inline-flex items-center gap-2">
              <Phone className="size-4" /> {settings.phone}
            </span>
            <span className="inline-flex items-center gap-2">
              <Clock className="size-4" /> {formatClock(settings.openingTime)} – {formatClock(settings.closingTime)}
            </span>
          </div>
        </div>
      </div>
      <main className="flex items-center justify-center px-5 py-10 sm:px-10">
        <div className="w-full max-w-[400px]">
          <div className="mb-8 lg:hidden">
            <Logo name={settings.name} src={logoUrl(settings)} />
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}
