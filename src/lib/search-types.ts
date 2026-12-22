export const SEARCH_GROUPS = [
  "Patients",
  "Price list",
  "Appointments",
  "Visits",
  "Treatments",
  "Invoices",
  "Payments",
  "Prescriptions",
  "Staff",
  "Inventory",
  "Expenses",
] as const;

export type SearchGroup = (typeof SEARCH_GROUPS)[number];

export type SearchResult = {
  id: string;
  /** Its whole number was typed, such as ADC-000125 or INV-000042. */
  isExact?: boolean;
  group: SearchGroup;
  title: string;
  subtitle?: string;
  meta?: string;
  href: string;
};
