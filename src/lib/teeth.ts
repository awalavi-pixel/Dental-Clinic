/**
 * Teeth are stored in FDI / ISO 3950 two-digit notation (quadrant + position). The Universal (ADA)
 * system is a display conversion: permanent teeth 1–32 starting at the upper right third molar,
 * primary teeth A–T starting at the upper right second molar, both running around the arch
 * upper right → upper left → lower left → lower right.
 */

export const TOOTH_NOTATIONS = ["FDI", "Universal"] as const;
export type ToothNotation = (typeof TOOTH_NOTATIONS)[number];

export const toothNotationLabels: Record<ToothNotation, string> = {
  FDI: "FDI (ISO 3950)",
  Universal: "Universal (ADA)",
};

export type Dentition = "permanent" | "primary";

/** Chart layout as seen facing the patient: the patient's right side is on the left of the screen. */
export const ARCHES: Record<Dentition, { upper: string[]; lower: string[] }> = {
  permanent: {
    upper: ["18", "17", "16", "15", "14", "13", "12", "11", "21", "22", "23", "24", "25", "26", "27", "28"],
    lower: ["48", "47", "46", "45", "44", "43", "42", "41", "31", "32", "33", "34", "35", "36", "37", "38"],
  },
  primary: {
    upper: ["55", "54", "53", "52", "51", "61", "62", "63", "64", "65"],
    lower: ["85", "84", "83", "82", "81", "71", "72", "73", "74", "75"],
  },
};

const ORDER = [...ARCHES.permanent.upper, ...ARCHES.permanent.lower, ...ARCHES.primary.upper, ...ARCHES.primary.lower];
const ORDER_INDEX = new Map(ORDER.map((tooth, i) => [tooth, i]));

export function isTooth(code: string): boolean {
  return ORDER_INDEX.has(code);
}

export function dentitionOf(tooth: string): Dentition {
  return Number(tooth[0]) >= 5 ? "primary" : "permanent";
}

/** Teeth on the patient's right (shown on the left of the chart): mesial faces right on screen. */
export function isPatientRight(tooth: string): boolean {
  return ["1", "4", "5", "8"].includes(tooth[0]);
}

export function isUpper(tooth: string): boolean {
  return ["1", "2", "5", "6"].includes(tooth[0]);
}

const LETTERS = "ABCDEFGHIJKLMNOPQRST";

export function toothLabel(tooth: string, notation: ToothNotation): string {
  if (notation === "FDI") return tooth;
  const quadrant = Number(tooth[0]);
  const position = Number(tooth[1]);
  switch (quadrant) {
    case 1:
      return String(9 - position);
    case 2:
      return String(8 + position);
    case 3:
      return String(25 - position);
    case 4:
      return String(24 + position);
    case 5:
      return LETTERS[5 - position];
    case 6:
      return LETTERS[4 + position];
    case 7:
      return LETTERS[15 - position];
    case 8:
      return LETTERS[14 + position];
    default:
      throw new Error(`Unknown tooth ${tooth}`);
  }
}

export type ToothKind = "molar" | "premolar" | "canine" | "incisor";

export function toothKind(tooth: string): ToothKind {
  const position = Number(tooth[1]);
  if (dentitionOf(tooth) === "primary") return position >= 4 ? "molar" : position === 3 ? "canine" : "incisor";
  return position >= 6 ? "molar" : position >= 4 ? "premolar" : position === 3 ? "canine" : "incisor";
}

const QUADRANT_NAMES = ["", "Upper right", "Upper left", "Lower left", "Lower right"];
const PERMANENT_NAMES = ["", "central incisor", "lateral incisor", "canine", "first premolar", "second premolar", "first molar", "second molar", "third molar"];
const PRIMARY_NAMES = ["", "central incisor", "lateral incisor", "canine", "first molar", "second molar"];

/** "Upper right first molar", "Lower left primary canine". */
export function toothName(tooth: string): string {
  const quadrant = Number(tooth[0]);
  const position = Number(tooth[1]);
  if (quadrant >= 5) return `${QUADRANT_NAMES[quadrant - 4]} primary ${PRIMARY_NAMES[position]}`;
  return `${QUADRANT_NAMES[quadrant]} ${PERMANENT_NAMES[position]}`;
}

/** Position of a tooth in chart order (upper right to upper left, then lower left to lower right). */
export function toothOrder(tooth: string): number {
  return ORDER_INDEX.get(tooth) ?? 999;
}

export function sortTeeth(teeth: string[]): string[] {
  return [...teeth].sort((a, b) => toothOrder(a) - toothOrder(b));
}

export function formatTeeth(teeth: string[], notation: ToothNotation): string {
  return sortTeeth(teeth)
    .map((t) => toothLabel(t, notation))
    .join(", ");
}

/** Tooth surfaces, as recorded on the chart. Occlusal covers incisal; buccal covers labial; lingual covers palatal. */
export const SURFACES = ["M", "O", "D", "B", "L"] as const;
export type Surface = (typeof SURFACES)[number];

export const surfaceLabels: Record<Surface, string> = {
  M: "Mesial",
  O: "Occlusal / incisal",
  D: "Distal",
  B: "Buccal / labial",
  L: "Lingual / palatal",
};

export function formatSurfaces(surfaces: string[]): string {
  return SURFACES.filter((s) => surfaces.includes(s)).join("");
}

/** Conditions that affect individual surfaces; every other condition describes the whole tooth. */
export const SURFACE_CONDITIONS = ["decayed", "filled", "fractured"];

export const TOOTH_CONDITIONS = [
  "healthy",
  "decayed",
  "filled",
  "missing",
  "extracted",
  "crown",
  "root_canal",
  "implant",
  "bridge",
  "veneer",
  "fractured",
  "impacted",
  "mobile",
  "other",
] as const;
export type ToothConditionValue = (typeof TOOTH_CONDITIONS)[number];
