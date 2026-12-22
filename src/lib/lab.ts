import type { Tone } from "./labels";
import { formatTeeth, type ToothNotation } from "./teeth";

/** Work made by a dental laboratory: its vocabulary, and where it is according to its dates. */

/** What laboratories usually make; any other wording can be typed. */
export const USUAL_LAB_WORK = [
  "Crown",
  "Bridge",
  "Veneer",
  "Inlay or onlay",
  "Post and core",
  "Implant crown",
  "Full denture",
  "Partial denture",
  "Denture repair",
  "Aligners",
  "Retainer",
  "Night guard",
  "Study models",
];

/** The VITA classical shade guide; labs with another guide get its number typed in. */
export const USUAL_SHADES = ["A1", "A2", "A3", "A3.5", "A4", "B1", "B2", "B3", "B4", "C1", "C2", "C3", "C4", "D2", "D3", "D4"];

type LabDates = { dueOn: string; receivedOn: string | null; fittedOn: string | null; cancelledAt: Date | null };

export type LabStage = "at_lab" | "back" | "fitted" | "cancelled";

/** Where the work is: at the laboratory, back and waiting to be fitted, fitted, or cancelled. */
export function labStage(order: Omit<LabDates, "dueOn">): LabStage {
  if (order.cancelledAt) return "cancelled";
  if (order.fittedOn) return "fitted";
  return order.receivedOn ? "back" : "at_lab";
}

/** The laboratory should have returned it before today. */
export const isLate = (order: LabDates, today: string): boolean => labStage(order) === "at_lab" && order.dueOn < today;

export const labStageMeta: Record<LabStage, { label: string; tone: Tone }> = {
  at_lab: { label: "At the laboratory", tone: "blue" },
  back: { label: "Ready to fit", tone: "amber" },
  fitted: { label: "Fitted", tone: "green" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

type Work = { work: string; toothNumbers: string[] };

/** "Crown (36, 37)": what is made and for which teeth. */
export function labWorkName({ work, toothNumbers }: Work, notation: ToothNotation): string {
  return toothNumbers.length ? `${work} (${formatTeeth(toothNumbers, notation)})` : work;
}

/** The work inside a sentence: "Zirconia crown" → "zirconia crown", while "PFM crown" stays. */
export function labWorkInText(work: string): string {
  return work.replace(/^[A-Z](?=[a-z])/, (letter) => letter.toLowerCase());
}
