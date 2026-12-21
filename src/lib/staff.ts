/** Mirrors the employment_status database enum. Inactive staff cannot sign in. */
export const EMPLOYMENT_STATUSES = ["active", "on_leave", "inactive"] as const;

export type EmploymentStatus = (typeof EMPLOYMENT_STATUSES)[number];

/** Colours a dentist's appointments can have in the calendar; readable with white text in both themes. */
export const CALENDAR_COLORS = ["#3979B9", "#0E8A7B", "#7652C2", "#C2621F", "#B8436A", "#4C7A22", "#2F5E8C", "#8A5A12"] as const;

export const CALENDAR_COLOR_NAMES: Record<(typeof CALENDAR_COLORS)[number], string> = {
  "#3979B9": "Blue",
  "#0E8A7B": "Teal",
  "#7652C2": "Violet",
  "#C2621F": "Orange",
  "#B8436A": "Rose",
  "#4C7A22": "Green",
  "#2F5E8C": "Navy",
  "#8A5A12": "Brown",
};

/** A short, readable name for the browser and system in a user-agent string, e.g. "Chrome on Windows". */
export function describeDevice(userAgent: string | null): string {
  if (!userAgent) return "Unknown device";
  const browser = /Edg\//.test(userAgent)
    ? "Edge"
    : /OPR\//.test(userAgent)
      ? "Opera"
      : /Firefox\/|FxiOS\//.test(userAgent)
        ? "Firefox"
        : /Chrome\/|CriOS\//.test(userAgent)
          ? "Chrome"
          : /Safari\//.test(userAgent)
            ? "Safari"
            : "Browser";
  // iPhone and iPad user agents also say "Mac OS X", and Android ones say "Linux": test those first.
  const system = /iPhone/.test(userAgent)
    ? "iPhone"
    : /iPad/.test(userAgent)
      ? "iPad"
      : /Android/.test(userAgent)
        ? "Android"
        : /Windows/.test(userAgent)
          ? "Windows"
          : /Macintosh|Mac OS X/.test(userAgent)
            ? "Mac"
            : /Linux|X11/.test(userAgent)
              ? "Linux"
              : null;
  return system ? `${browser} on ${system}` : browser;
}

const HONORIFIC = /^(dr|prof|mr|mrs|ms|miss)\.?$/i;

/** How the dashboard greets someone: "Dr. Abdullah Arfeen" → "Dr. Abdullah", "Hina Siddiqui" → "Hina". */
export function greetingName(fullName: string): string {
  const words = fullName.trim().split(/\s+/);
  return HONORIFIC.test(words[0]) && words.length > 1 ? `${words[0]} ${words[1]}` : words[0];
}
