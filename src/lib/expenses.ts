/** Mirrors the expense_category database enum. */
export const EXPENSE_CATEGORIES = [
  "rent",
  "electricity",
  "salaries",
  "equipment",
  "dental_supplies",
  "laboratory",
  "maintenance",
  "marketing",
  "internet",
  "utilities",
  "other",
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];
