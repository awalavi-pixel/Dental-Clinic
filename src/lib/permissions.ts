/**
 * Role-based access control. The owner always has every permission. Every other role starts from
 * the defaults below; the owner can change them in Settings → Roles & permissions (stored in
 * clinic_settings.role_permissions, which replaces the default list for that role).
 */
export const PERMISSIONS = {
  "patients.view": "View patient list and basic details",
  "patients.create": "Register patients",
  "patients.edit": "Edit patient details",
  "patients.delete": "Archive patients",
  "patients.merge": "Merge duplicate patients",
  "medical.view": "View medical history, clinical notes, dental chart and treatment records",
  "records.all": "Open the clinical records of every patient, not only those they treat",
  "clinical.write": "Record visits, treatments, dental chart, plans and clinical notes",
  "prescriptions.write": "Create prescriptions",
  "lab.manage": "Order and follow lab work (crowns, dentures…)",
  "appointments.view": "View appointments and calendar",
  "appointments.manage": "Book, reschedule and update appointments",
  "followups.manage": "Create and manage follow-ups",
  "billing.view": "View invoices, payments and balances",
  "billing.create": "Create and edit invoices",
  "payments.record": "Record payments",
  "payments.void": "Void payments and invoices",
  "discounts.authorize": "Authorise discounts",
  "documents.view": "View patient documents and X-rays",
  "documents.upload": "Upload and remove patient documents",
  "inventory.view": "View inventory",
  "inventory.manage": "Manage inventory, stock and suppliers",
  "expenses.view": "View expenses",
  "expenses.manage": "Record and edit expenses",
  "closing.manage": "Count the cash and close the day",
  "reports.financial": "View revenue, collections and financial reports",
  "reports.operational": "View patient and appointment analytics",
  "staff.view": "View staff directory",
  "staff.manage": "Manage staff accounts",
  "settings.manage": "Change clinic settings",
  "audit.view": "View the audit log",
  "data.export": "Export all clinic data (patients, invoices, payments…)",
} as const;

export type Permission = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

export const ROLES = ["owner", "dentist", "receptionist", "accountant", "manager"] as const;
export type Role = (typeof ROLES)[number];
/** The roles whose permissions the owner can change; the owner's own cannot be. */
export const CONFIGURABLE_ROLES = ["dentist", "receptionist", "accountant", "manager"] as const satisfies readonly Role[];
export type ConfigurableRole = (typeof CONFIGURABLE_ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  owner: "Clinic Owner",
  dentist: "Dentist",
  receptionist: "Receptionist",
  accountant: "Accountant",
  manager: "Clinic Manager",
};

export const PERMISSION_GROUPS: { label: string; permissions: Permission[] }[] = [
  { label: "Patients", permissions: ["patients.view", "patients.create", "patients.edit", "patients.delete", "patients.merge"] },
  { label: "Clinical", permissions: ["medical.view", "records.all", "clinical.write", "prescriptions.write", "lab.manage", "documents.view", "documents.upload"] },
  { label: "Scheduling", permissions: ["appointments.view", "appointments.manage", "followups.manage"] },
  {
    label: "Billing",
    permissions: ["billing.view", "billing.create", "payments.record", "payments.void", "discounts.authorize"],
  },
  { label: "Operations", permissions: ["inventory.view", "inventory.manage", "expenses.view", "expenses.manage", "closing.manage"] },
  { label: "Insights", permissions: ["reports.financial", "reports.operational"] },
  { label: "Administration", permissions: ["staff.view", "staff.manage", "settings.manage", "audit.view", "data.export"] },
];

export const DEFAULT_ROLE_PERMISSIONS: Record<ConfigurableRole, Permission[]> = {
  dentist: [
    "patients.view",
    "patients.create",
    "patients.edit",
    "medical.view",
    "clinical.write",
    "prescriptions.write",
    "lab.manage",
    "appointments.view",
    "appointments.manage",
    "followups.manage",
    "billing.view",
    "billing.create",
    "payments.record",
    "discounts.authorize",
    "documents.view",
    "documents.upload",
    "inventory.view",
    "reports.operational",
    "staff.view",
  ],
  receptionist: [
    "patients.view",
    "patients.create",
    "patients.edit",
    "records.all",
    "lab.manage",
    "appointments.view",
    "appointments.manage",
    "followups.manage",
    "billing.view",
    "billing.create",
    "payments.record",
    "documents.view",
    "documents.upload",
    "inventory.view",
    "staff.view",
  ],
  accountant: [
    "patients.view",
    "records.all",
    "billing.view",
    "billing.create",
    "payments.record",
    "payments.void",
    "expenses.view",
    "expenses.manage",
    "closing.manage",
    "inventory.view",
    "reports.financial",
    "reports.operational",
    "staff.view",
    "data.export",
  ],
  manager: [
    "patients.view",
    "patients.create",
    "patients.edit",
    "patients.delete",
    "patients.merge",
    "records.all",
    "lab.manage",
    "appointments.view",
    "appointments.manage",
    "followups.manage",
    "billing.view",
    "billing.create",
    "payments.record",
    "payments.void",
    "discounts.authorize",
    "documents.view",
    "documents.upload",
    "inventory.view",
    "inventory.manage",
    "expenses.view",
    "expenses.manage",
    "closing.manage",
    "reports.financial",
    "reports.operational",
    "staff.view",
    "audit.view",
    "data.export",
  ],
};

/**
 * What opens or changes a patient's clinical record. Without "records.all" these hold only for the patients a
 * person treats, which is the standard for dentists. The other roles work for every patient of the clinic, so
 * they always have "records.all" and it is not offered as a choice.
 */
export const RECORD_PERMISSIONS: readonly Permission[] = ["medical.view", "clinical.write", "prescriptions.write", "lab.manage", "documents.view", "documents.upload"];

/** The permissions that hold for every patient, also those someone else treats. */
export function clinicWide(permissions: readonly Permission[]): Permission[] {
  return permissions.filter((p) => permissions.includes("records.all") || !RECORD_PERMISSIONS.includes(p));
}

/** Whether a permission is a choice for the role: see "records.all" above. */
export const isChoiceFor = (role: Role, permission: Permission): boolean => permission !== "records.all" || role === "dentist";

/** Permissions that only make sense together with another one: recording treatments needs the medical record in view. */
const NEEDS: Partial<Record<Permission, Permission>> = {
  "patients.create": "patients.view",
  "patients.edit": "patients.view",
  "patients.delete": "patients.view",
  "patients.merge": "patients.view",
  "medical.view": "patients.view",
  "clinical.write": "medical.view",
  "prescriptions.write": "medical.view",
  "lab.manage": "patients.view",
  "documents.view": "patients.view",
  "documents.upload": "documents.view",
  "appointments.view": "patients.view",
  "appointments.manage": "appointments.view",
  "followups.manage": "patients.view",
  "billing.view": "patients.view",
  "billing.create": "billing.view",
  "payments.record": "billing.view",
  "payments.void": "billing.view",
  "inventory.manage": "inventory.view",
  "expenses.manage": "expenses.view",
  "staff.manage": "staff.view",
};

/** The list after allowing or withdrawing one permission: what it needs comes along, and what needs it goes too. */
export function togglePermission(list: readonly Permission[], permission: Permission, allow: boolean): Permission[] {
  const next = new Set(list);
  if (allow) {
    for (let p: Permission | undefined = permission; p; p = NEEDS[p]) next.add(p);
  } else {
    const withdraw = (p: Permission) => {
      next.delete(p);
      for (const other of ALL_PERMISSIONS) if (NEEDS[other] === p) withdraw(other);
    };
    withdraw(permission);
  }
  return ALL_PERMISSIONS.filter((p) => next.has(p));
}

/** The first permission in the list whose prerequisite is not in it, with that prerequisite. */
export function unmetNeed(list: readonly Permission[]): { permission: Permission; needs: Permission } | null {
  for (const permission of list) {
    const needs = NEEDS[permission];
    if (needs && !list.includes(needs)) return { permission, needs };
  }
  return null;
}

export function permissionsForRole(role: Role, overrides: Record<string, string[]>): Set<Permission> {
  if (role === "owner") return new Set(ALL_PERMISSIONS);
  const configured = overrides[role];
  const list = configured ? configured.filter((p): p is Permission => p in PERMISSIONS) : DEFAULT_ROLE_PERMISSIONS[role];
  return new Set(list);
}

/** Every role's permissions with the clinic's changes applied, e.g. for showing what a role can do. */
export function permissionsByRole(overrides: Record<string, string[]>): Record<Role, Permission[]> {
  return Object.fromEntries(ROLES.map((role) => [role, [...permissionsForRole(role, overrides)]])) as Record<Role, Permission[]>;
}
