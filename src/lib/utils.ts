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

/** International digits for WhatsApp/SMS (Pakistani default): "0300-1234567" → "923001234567". */
export function internationalNumber(phone: string): string {
  const d = digits(phone);
  if (d.startsWith("00")) return d.slice(2);
  if (d.startsWith("0")) return `92${d.slice(1)}`;
  return d;
}

/** Puts a patient's details into a message text. A sentence with a detail that is null, because it is not known, is left out. */
export function fillTemplate(template: string, values: Record<string, string | null>): string {
  const missing = Object.keys(values).filter((key) => values[key] === null);
  const sentences = template.match(/[^.!?۔؟\n]*[.!?۔؟\n]+|[^.!?۔؟\n]+/g) ?? [];
  return sentences
    .filter((sentence) => !missing.some((key) => sentence.includes(`{${key}}`)))
    .join("")
    .trim()
    .replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);
}

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

const listFormat = new Intl.ListFormat("en-GB");

/** "Monday, Tuesday and Friday". */
export function formatList(items: readonly string[]): string {
  return listFormat.format(items);
}
