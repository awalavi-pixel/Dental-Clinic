/** Where an audit entry's record can be opened, or null when it has no page of its own. */
const ENTITY_PAGES: Record<string, (id: string) => string> = {
  patient: (id) => `/patients/${id}`,
  appointment: (id) => `/appointments/${id}`,
  invoice: (id) => `/billing/invoices/${id}`,
  inventory: (id) => `/inventory/${id}`,
  prescription: (id) => `/prescriptions/${id}`,
  staff: (id) => `/staff/${id}`,
  closing: (day) => `/reports?tab=closing&date=${day}`,
};

/** The record's own page, else the patient's file for patient-related entries. */
export function auditHref(entry: { entityType: string; entityId: string | null; patientId: string | null }): string | null {
  const page = ENTITY_PAGES[entry.entityType];
  if (page && entry.entityId) return page(entry.entityId);
  return entry.patientId ? `/patients/${entry.patientId}` : null;
}

