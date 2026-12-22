import { addDays, type DateString } from "./dates";
import { formatQuantity, money, type MoneyInput } from "./money";

/** Movements that add stock, then those that remove it (the order the stock dialogs offer them). */
export const STOCK_IN_TYPES = ["purchase", "adjustment_in"] as const;
export const STOCK_OUT_TYPES = ["usage", "expired", "damaged", "return", "adjustment_out"] as const;
export const MOVEMENT_TYPES = [...STOCK_IN_TYPES, ...STOCK_OUT_TYPES] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];

export function isStockIn(type: MovementType): boolean {
  return (STOCK_IN_TYPES as readonly string[]).includes(type);
}

/** Corrections change the recorded count to match a physical count; they need a reason. */
export function isCorrection(type: MovementType): boolean {
  return type === "adjustment_in" || type === "adjustment_out";
}

/** Typing suggestions for new items; the clinic uses whatever categories and units it likes. */
export const SUGGESTED_CATEGORIES = ["Gloves", "Masks", "Dental composites", "Anaesthetics", "Needles", "Dental burs", "Sterilisation supplies", "Impression materials", "Crowns", "Other consumables"];
const UNIT_PLURALS: Record<string, string> = {
  piece: "pieces", box: "boxes", pack: "packs", pair: "pairs", bottle: "bottles", tube: "tubes", syringe: "syringes", cartridge: "cartridges", kit: "kits", roll: "rolls", ml: "ml", g: "g",
};
export const SUGGESTED_UNITS = Object.keys(UNIT_PLURALS);

/** "1 box", "21 boxes", "250 ml". A unit of the clinic's own is shown the way it is written. */
export function formatStock(quantity: MoneyInput, unit: string): string {
  return `${formatQuantity(quantity)} ${money(quantity).eq(1) ? unit : (UNIT_PLURALS[unit] ?? unit)}`;
}

/** Stock on hand that expires within this many days is flagged. */
export const EXPIRY_WARNING_DAYS = 30;

/** "out": nothing left; "low": at or below the minimum the clinic set (a minimum of 0 means not tracked). */
export function stockAlert(currentStock: MoneyInput, minStock: MoneyInput): "out" | "low" | null {
  const current = money(currentStock);
  if (current.isZero()) return "out";
  const min = money(minStock);
  return min.greaterThan(0) && current.lessThanOrEqualTo(min) ? "low" : null;
}

/** Only stock still on hand can expire. */
export function expiryAlert(expiryDate: DateString | null, currentStock: MoneyInput, today: DateString): "expired" | "expiring" | null {
  if (!expiryDate || money(currentStock).isZero()) return null;
  if (expiryDate < today) return "expired";
  return expiryDate <= addDays(today, EXPIRY_WARNING_DAYS) ? "expiring" : null;
}
