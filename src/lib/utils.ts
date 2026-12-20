import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function initials(name: string): string {
  const words = name
    .replace(/^(dr|mr|mrs|ms|miss)\.?\s+/i, "")
    .split(/\s+/)
    .filter(Boolean);
  return ((words[0]?.[0] ?? "") + (words.length > 1 ? words[words.length - 1][0] : "")).toUpperCase();
}

/** Stable pastel hue per name, for initials avatars. */
export function hueFor(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) % 360;
  return h;
}

/** Digits only, e.g. "0334-3538315" → "03343538315". */
export function digits(value: string): string {
  return value.replace(/\D/g, "");
}

/** International number for wa.me links (Pakistan default: 03xx… → 923xx…). */
export function whatsappNumber(phone: string): string {
  const d = digits(phone);
  if (d.startsWith("0") && d.length === 11) return `92${d.slice(1)}`;
  if (d.startsWith("92")) return d;
  return d;
}

export function fillTemplate(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);
}

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}
