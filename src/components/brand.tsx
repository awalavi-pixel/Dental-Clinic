import { useId } from "react";
import { cn } from "@/lib/utils";

export const TOOTH_PATH =
  "M12 4.4C10.6 3.2 9.1 2.6 7.6 2.6 4.9 2.6 3.2 4.7 3.2 7.6c0 2 .6 3.4 1.1 5.1.6 2.1.9 4.6 1.6 6.7.4 1.3 1 2.1 1.7 2.1.9 0 1.3-.9 1.6-2.3.4-1.9.6-3.6 1.3-4.6.4-.6.9-.9 1.5-.9s1.1.3 1.5.9c.7 1 .9 2.7 1.3 4.6.3 1.4.7 2.3 1.6 2.3.7 0 1.3-.8 1.7-2.1.7-2.1 1-4.6 1.6-6.7.5-1.7 1.1-3.1 1.1-5.1 0-2.9-1.7-5-4.4-5-1.5 0-3 .6-4.4 1.8z";

/** Outline tooth glyph sized like a lucide icon. */
export function ToothIcon({ className, strokeWidth = 1.75 }: { className?: string; strokeWidth?: number }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinejoin="round" className={cn("size-4", className)} aria-hidden>
      <path d={TOOTH_PATH} />
    </svg>
  );
}

/** The clinic's logo, or the tooth mark until it uploads one. Logos sit on white, so dark lettering stays readable on the dark theme. */
export function LogoMark({ src, className }: { src: string | null; className?: string }) {
  // Its own name for each logo: a gradient inside a hidden one, such as the sidebar's on a phone, paints nothing.
  const gradient = useId();
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element -- already sized on upload and cached for good
    return <img src={src} alt="" className={cn("h-10 w-auto max-w-24 rounded-lg bg-white object-contain p-1", className)} />;
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" className={cn("size-10", className)} aria-hidden>
      <defs>
        <linearGradient id={gradient} x1="3" y1="3" x2="21" y2="22" gradientUnits="userSpaceOnUse">
          <stop stopColor="#7cc0ff" />
          <stop offset="1" stopColor="#2f6fe4" />
        </linearGradient>
      </defs>
      <path d={TOOTH_PATH} stroke={`url(#${gradient})`} strokeWidth={1.6} strokeLinejoin="round" />
      <path d="M7.4 6.2c.9-.9 2.4-1.1 3.6-.4" stroke={`url(#${gradient})`} strokeWidth={1.2} strokeLinecap="round" opacity={0.7} />
    </svg>
  );
}

export function Logo({ name, src }: { name: string; src: string | null }) {
  const [first, ...rest] = name.split(" ");
  return (
    <div className="flex items-center gap-2.5">
      <LogoMark src={src} className="shrink-0" />
      <div className="min-w-0 leading-none">
        <div className="truncate text-[17px] font-bold tracking-[0.04em] text-foreground">{first}</div>
        {rest.length > 0 && <div className="mt-1 truncate text-[10.5px] font-medium uppercase tracking-[0.22em] text-muted-foreground">{rest.join(" ")}</div>}
      </div>
    </div>
  );
}
