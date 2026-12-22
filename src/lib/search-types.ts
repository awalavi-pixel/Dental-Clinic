export const SEARCH_GROUPS = [
  "Patients",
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
  group: SearchGroup;
  title: string;
  subtitle?: string;
  meta?: string;
  href: string;
};

export type SearchResponse = { query: string; directHref: string | null; results: SearchResult[] };
