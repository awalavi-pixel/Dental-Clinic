import { cn } from "@/lib/utils";

const MOLAR =
  "M200 58C190 50 176 42 158 42C130 42 112 64 112 96C112 124 124 146 130 170C137 197 137 232 146 262C150 276 161 277 165 263C172 236 174 200 200 200C226 200 228 236 235 263C239 277 250 276 254 262C263 232 263 197 270 170C276 146 288 124 288 96C288 64 270 42 242 42C224 42 210 50 200 58Z";

const PARTICLES = [
  [62, 62, 1.6],
  [338, 84, 1.3],
  [306, 30, 1],
  [88, 236, 1.2],
  [356, 236, 1.5],
];

const blur = { filterUnits: "userSpaceOnUse", x: 0, y: 0, width: 400, height: 320 } as const;

/** The glowing molar in its orbit from the clinic's design, for dark backgrounds. Drawn as SVG: sharp at every size. */
export function HeroTooth({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 400 320" className={cn("h-auto w-full", className)} aria-hidden>
      <defs>
        <radialGradient id="ht-halo">
          <stop offset="0" stopColor="#3b82f6" stopOpacity="0.5" />
          <stop offset="0.5" stopColor="#1d4ed8" stopOpacity="0.16" />
          <stop offset="1" stopColor="#1d4ed8" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="ht-floor">
          <stop offset="0" stopColor="#60a5fa" stopOpacity="0.6" />
          <stop offset="1" stopColor="#60a5fa" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="ht-enamel" x1="0.1" y1="0" x2="0.9" y2="1">
          <stop offset="0" stopColor="#f4f9ff" />
          <stop offset="0.38" stopColor="#cfe1fb" />
          <stop offset="0.72" stopColor="#8fb4ea" />
          <stop offset="1" stopColor="#4f7fce" />
        </linearGradient>
        <linearGradient id="ht-sides" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#1e4fa8" stopOpacity="0.55" />
          <stop offset="0.18" stopColor="#1e4fa8" stopOpacity="0" />
          <stop offset="0.72" stopColor="#1e4fa8" stopOpacity="0" />
          <stop offset="1" stopColor="#173f8f" stopOpacity="0.75" />
        </linearGradient>
        <linearGradient id="ht-tips" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0.55" stopColor="#1d4ed8" stopOpacity="0" />
          <stop offset="1" stopColor="#1d4ed8" stopOpacity="0.55" />
        </linearGradient>
        <linearGradient id="ht-rear" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1b3f86" />
          <stop offset="1" stopColor="#3f6fc4" />
        </linearGradient>
        <linearGradient id="ht-ring" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#38bdf8" stopOpacity="0.15" />
          <stop offset="0.3" stopColor="#38bdf8" />
          <stop offset="0.55" stopColor="#e0f2fe" />
          <stop offset="0.8" stopColor="#38bdf8" />
          <stop offset="1" stopColor="#3b82f6" stopOpacity="0.35" />
        </linearGradient>
        <filter id="ht-blur-2" {...blur}>
          <feGaussianBlur stdDeviation="2" />
        </filter>
        <filter id="ht-blur-5" {...blur}>
          <feGaussianBlur stdDeviation="5" />
        </filter>
        <filter id="ht-blur-9" {...blur}>
          <feGaussianBlur stdDeviation="9" />
        </filter>
        <clipPath id="ht-inside">
          <path d={MOLAR} />
        </clipPath>
      </defs>

      <circle cx={200} cy={156} r={156} fill="url(#ht-halo)" />
      <ellipse cx={200} cy={284} rx={112} ry={15} fill="url(#ht-floor)" />
      {PARTICLES.map(([x, y, r]) => (
        <circle key={x} cx={x} cy={y} r={r} fill="#bfdbfe" opacity={0.85} />
      ))}

      {/* the far half of the orbit, the glow around the tooth and its rear root */}
      <path d="M30 178A170 42 0 0 1 370 178" transform="rotate(-13 200 178)" fill="none" stroke="url(#ht-ring)" strokeWidth={3} opacity={0.55} />
      <path d={MOLAR} fill="#60a5fa" opacity={0.75} filter="url(#ht-blur-9)" />
      <path d="M176 186C180 212 184 236 190 248C195 258 206 258 210 248C216 236 220 212 224 186Z" fill="url(#ht-rear)" />

      <g clipPath="url(#ht-inside)">
        <path d={MOLAR} fill="url(#ht-enamel)" />
        <path d={MOLAR} fill="url(#ht-sides)" />
        <path d={MOLAR} fill="url(#ht-tips)" />
        {/* light on both cusps, the groove between them, the neck and the shaded inside of the roots */}
        <ellipse cx={152} cy={82} rx={26} ry={36} transform="rotate(14 152 82)" fill="#fff" opacity={0.95} filter="url(#ht-blur-9)" />
        <ellipse cx={238} cy={76} rx={24} ry={24} fill="#fff" opacity={0.7} filter="url(#ht-blur-9)" />
        <path d="M200 54C197 72 202 92 199 112" fill="none" stroke="#2f62b8" strokeWidth={9} opacity={0.5} filter="url(#ht-blur-5)" />
        <path d="M122 160C150 178 178 170 200 176C222 170 250 178 278 160" fill="none" stroke="#2f62b8" strokeWidth={7} opacity={0.38} filter="url(#ht-blur-5)" />
        <path d="M168 262C174 232 178 202 200 199C222 202 226 232 232 262" fill="none" stroke="#1f4fa6" strokeWidth={13} opacity={0.6} filter="url(#ht-blur-5)" />
        {/* reflections along the edges */}
        <path d="M141 176C147 202 147 232 153 258" fill="none" stroke="#fff" strokeWidth={5} opacity={0.7} filter="url(#ht-blur-2)" />
        <path d="M250 178C247 204 247 230 243 254" fill="none" stroke="#fff" strokeWidth={4} opacity={0.35} filter="url(#ht-blur-2)" />
        <path d="M128 98C126 78 137 58 156 54" fill="none" stroke="#fff" strokeWidth={5} strokeLinecap="round" opacity={0.95} filter="url(#ht-blur-2)" />
        <path d="M272 116C278 100 276 78 264 64" fill="none" stroke="#bfe0ff" strokeWidth={3.5} strokeLinecap="round" opacity={0.9} filter="url(#ht-blur-2)" />
      </g>
      <path d={MOLAR} fill="none" stroke="#dbeafe" strokeOpacity={0.75} strokeWidth={1.2} />

      {/* the near half of the orbit */}
      <g transform="rotate(-13 200 178)" fill="none">
        <path d="M30 178A170 42 0 0 0 370 178" stroke="#38bdf8" strokeWidth={12} opacity={0.45} filter="url(#ht-blur-5)" />
        <path d="M30 178A170 42 0 0 0 370 178" stroke="url(#ht-ring)" strokeWidth={4} />
      </g>
    </svg>
  );
}
