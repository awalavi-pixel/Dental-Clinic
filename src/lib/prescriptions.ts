import { startsInUrdu } from "./print-text";

/**
 * How a medicine is taken, in parts: ["1 tablet", "Every 8 hours", "for 3 days"]. They are kept apart, and each
 * is shown in a direction of its own, because English and Urdu joined into one line would change places.
 */
export function directions(item: { dosage: string | null; frequency: string | null; duration: string | null }): string[] {
  const duration = item.duration && (startsInUrdu(item.duration) ? item.duration : `for ${item.duration}`);
  return [item.dosage, item.frequency, duration].filter((part) => !!part) as string[];
}
