import { TOOTH_PATH } from "./brand";
import { cn } from "@/lib/utils";

/** The glowing tooth with an orbit ring from the clinic's dashboard design. Pure SVG, no image assets. */
export function HeroTooth({ className }: { className?: string }) {
  const cx = 200;
  const cy = 200;
  const rx = 178;
  const ry = 46;
  return (
    <svg viewBox="0 0 400 340" className={cn("h-auto w-full", className)} aria-hidden>
      <defs>
        <radialGradient id="ht-bg" cx="50%" cy="48%" r="50%">
          <stop offset="0" stopColor="#3b82f6" stopOpacity="0.55" />
          <stop offset="0.45" stopColor="#1d4ed8" stopOpacity="0.18" />
          <stop offset="1" stopColor="#0b1424" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="ht-enamel" x1="0.15" y1="0" x2="0.85" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.35" stopColor="#eef5ff" />
          <stop offset="0.7" stopColor="#c7d8f2" />
          <stop offset="1" stopColor="#7f9cc8" />
        </linearGradient>
        <radialGradient id="ht-shine" cx="0.35" cy="0.25" r="0.45">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.95" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="ht-ring" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#60a5fa" stopOpacity="0" />
          <stop offset="0.25" stopColor="#60a5fa" stopOpacity="0.9" />
          <stop offset="0.5" stopColor="#dbeafe" />
          <stop offset="0.75" stopColor="#60a5fa" stopOpacity="0.9" />
          <stop offset="1" stopColor="#60a5fa" stopOpacity="0" />
        </linearGradient>
        <radialGradient id="ht-floor" cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#60a5fa" stopOpacity="0.55" />
          <stop offset="1" stopColor="#60a5fa" stopOpacity="0" />
        </radialGradient>
        <filter id="ht-glow" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="7" />
        </filter>
        <filter id="ht-soft" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="2.2" />
        </filter>
        {/* Variants for use inside the 11× scaled tooth group (blur radius is in scaled units). */}
        <filter id="ht-glow-s" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="0.9" />
        </filter>
        <filter id="ht-soft-s" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="0.18" />
        </filter>
      </defs>

      <circle cx={cx} cy={170} r={170} fill="url(#ht-bg)" />
      <ellipse cx={cx} cy={312} rx={120} ry={16} fill="url(#ht-floor)" />

      {/* back half of the orbit */}
      <g transform={`rotate(-14 ${cx} ${cy})`}>
        <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill="none" stroke="url(#ht-ring)" strokeWidth={3} opacity={0.45} />
      </g>

      {/* tooth glow, body, edge and highlights */}
      <g transform="translate(68 18) scale(11)">
        <path d={TOOTH_PATH} fill="#60a5fa" opacity={0.6} filter="url(#ht-glow-s)" transform="translate(0 0.2)" />
        <path d={TOOTH_PATH} fill="url(#ht-enamel)" />
        <path d={TOOTH_PATH} fill="url(#ht-shine)" />
        <path d={TOOTH_PATH} fill="none" stroke="#e0ecff" strokeOpacity={0.9} strokeWidth={0.12} />
        <path d="M6.2 5.2c1.1-1.2 2.9-1.5 4.3-.6" fill="none" stroke="#ffffff" strokeWidth={0.55} strokeLinecap="round" opacity={0.9} filter="url(#ht-soft-s)" />
        <path d="M16.9 6.4c.5.9.6 2 .3 3" fill="none" stroke="#ffffff" strokeWidth={0.35} strokeLinecap="round" opacity={0.55} />
      </g>

      {/* front half of the orbit, drawn over the tooth */}
      <g transform={`rotate(-14 ${cx} ${cy})`}>
        <path d={`M ${cx - rx} ${cy} A ${rx} ${ry} 0 0 0 ${cx + rx} ${cy}`} fill="none" stroke="#3b82f6" strokeWidth={10} opacity={0.35} filter="url(#ht-glow)" />
        <path d={`M ${cx - rx} ${cy} A ${rx} ${ry} 0 0 0 ${cx + rx} ${cy}`} fill="none" stroke="url(#ht-ring)" strokeWidth={3.2} />
        <circle cx={cx + 92} cy={cy + 39} r={4} fill="#eff6ff" />
        <circle cx={cx + 92} cy={cy + 39} r={10} fill="#93c5fd" opacity={0.45} filter="url(#ht-soft)" />
      </g>

      {[
        [70, 70, 1.6],
        [330, 96, 1.3],
        [300, 40, 1],
        [96, 250, 1.2],
        [350, 230, 1.5],
      ].map(([x, y, r]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r={r} fill="#bfdbfe" opacity={0.85} />
      ))}
    </svg>
  );
}
