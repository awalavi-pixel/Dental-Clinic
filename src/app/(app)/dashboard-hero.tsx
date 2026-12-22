import { ClinicContact, ClinicName } from "@/components/clinic-identity";
import { HeroTooth } from "@/components/hero-tooth";
import { formatDate, type DateString } from "@/lib/dates";
import type { ClinicSettings } from "@/server/services/settings";

/**
 * The banner of the clinic's design, with what today holds. A navy panel on the light theme; on the dark
 * theme it has no edges and fills the top of the page.
 */
export function Hero({ greeting, today, summary, settings }: { greeting: string; today: DateString; summary: string; settings: ClinicSettings }) {
  return (
    <section className="relative isolate overflow-hidden rounded-2xl bg-linear-to-br from-[#14283f] via-[#173459] to-[#1f4b7d] px-6 py-7 text-white shadow-card dark:-mx-4 dark:-mt-6 dark:rounded-none dark:bg-none dark:px-4 dark:shadow-none sm:px-8 sm:dark:-mx-6 sm:dark:px-6 lg:py-5 lg:dark:-mx-8 lg:dark:-mt-8 lg:dark:px-8">
      <div aria-hidden className="absolute inset-0 -z-10 overflow-hidden dark:mask-b-from-50%">
        <div className="absolute inset-0 bg-[radial-gradient(46%_120%_at_72%_40%,rgb(37_99_235/0.34),transparent_72%)]" />
        <div className="absolute -right-10 -top-24 hidden h-[180%] w-56 rotate-[28deg] bg-linear-to-r from-transparent via-sky-400/10 to-transparent lg:block" />
      </div>
      <div className="flex items-center justify-between gap-8">
        <div className="min-w-0">
          <p className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.07] px-3 py-1 text-[13px]">
            <span className="size-1.5 rounded-full bg-sky-400" />
            <span>
              Welcome back, {greeting} <span aria-hidden>👋</span>
            </span>
          </p>
          <h1 className="mt-3 text-[26px] font-bold leading-tight tracking-tight sm:text-4xl xl:text-5xl short:text-4xl">
            <ClinicName name={settings.name} />
          </h1>
          {settings.tagline && <p className="mt-1 text-base text-white/70 sm:text-lg xl:text-xl short:text-base">{settings.tagline}</p>}
          <p className="mt-4 max-w-2xl text-sm text-white/85 short:mt-2">
            <span className="font-medium text-white">
              {formatDate(today, "long")}
              {summary && "."}
            </span>{" "}
            {summary}
          </p>
          <ClinicContact settings={settings} className="mt-4 hidden sm:flex short:hidden" />
        </div>
        <div className="hidden shrink-0 items-center gap-10 lg:flex 2xl:pr-4">
          <HeroTooth className="w-64 xl:w-72 short:w-52" />
          <p className="hidden text-2xl font-medium leading-snug text-white/75 2xl:block">
            Healthy Smile.
            <br />
            Happier You.
            <span aria-hidden className="mt-4 block h-px w-32 bg-linear-to-r from-sky-400 to-transparent" />
          </p>
        </div>
      </div>
    </section>
  );
}
