import { describe, expect, it } from "vitest";
import { canOpenPage, NAV_ITEMS } from "@/components/layout/nav-items";
import { QUICK_ACTIONS } from "@/lib/quick-actions";
import { ALL_PERMISSIONS, clinicWide, CONFIGURABLE_ROLES, DEFAULT_ROLE_PERMISSIONS, isChoiceFor, PERMISSION_GROUPS, permissionsByRole, permissionsForRole, RECORD_PERMISSIONS, togglePermission, unmetNeed, type Permission } from "@/lib/permissions";
import { canOpenReport } from "@/lib/reports";

const defaults = permissionsByRole({});

describe("what each role may do", () => {
  it("gives the owner everything, whatever is configured", () => {
    expect([...permissionsForRole("owner", { owner: [] })].sort()).toEqual([...ALL_PERMISSIONS].sort());
  });

  it("keeps medical records to dentists and the owner", () => {
    expect(CONFIGURABLE_ROLES.filter((role) => defaults[role].includes("medical.view"))).toEqual(["dentist"]);
    expect(CONFIGURABLE_ROLES.filter((role) => defaults[role].includes("clinical.write"))).toEqual(["dentist"]);
  });

  it("holds a dentist's clinical permissions to the patients they treat, unless the owner opens every record to them", () => {
    expect(clinicWide(defaults.dentist)).toEqual(defaults.dentist.filter((p) => !RECORD_PERMISSIONS.includes(p)));
    expect(clinicWide([...defaults.dentist, "records.all"])).toEqual([...defaults.dentist, "records.all"]);
    for (const role of ["owner", "receptionist", "accountant", "manager"] as const) expect(clinicWide(defaults[role]), role).toEqual(defaults[role]);
    expect(CONFIGURABLE_ROLES.filter((role) => isChoiceFor(role, "records.all"))).toEqual(["dentist"]);
  });

  it("keeps settings and staff accounts to the owner", () => {
    for (const permission of ["settings.manage", "staff.manage"] as const) {
      expect(CONFIGURABLE_ROLES.filter((role) => defaults[role].includes(permission))).toEqual([]);
    }
  });

  it("lets the front desk register, book, bill and take payments, but not void or authorise discounts", () => {
    const may = (permission: Permission) => defaults.receptionist.includes(permission);
    expect(["patients.create", "appointments.manage", "billing.create", "payments.record"].every((p) => may(p as Permission))).toBe(true);
    expect(["payments.void", "discounts.authorize", "reports.financial", "expenses.view"].some((p) => may(p as Permission))).toBe(false);
  });

  it("replaces a role's standard list with the clinic's own, ignoring permissions that no longer exist", () => {
    expect([...permissionsForRole("receptionist", { receptionist: ["patients.view", "retired.permission"] })]).toEqual(["patients.view"]);
  });
});

describe("permissions that need others", () => {
  it("is satisfied by every standard role", () => {
    for (const role of CONFIGURABLE_ROLES) expect(unmetNeed(DEFAULT_ROLE_PERMISSIONS[role])).toBeNull();
  });

  it("allows what a permission needs with it", () => {
    expect(togglePermission([], "clinical.write", true)).toEqual(["patients.view", "medical.view", "clinical.write"]);
  });

  it("withdraws what depends on a permission with it", () => {
    const left = togglePermission(DEFAULT_ROLE_PERMISSIONS.dentist, "medical.view", false);
    expect(left).not.toContain("clinical.write");
    expect(left).not.toContain("prescriptions.write");
    expect(left).toContain("patients.view");
    expect(togglePermission(DEFAULT_ROLE_PERMISSIONS.dentist, "patients.view", false).filter((p) => !["inventory.view", "reports.operational", "staff.view", "discounts.authorize"].includes(p))).toEqual([]);
  });

  it("names the first one missing", () => {
    expect(unmetNeed(["billing.create"])).toEqual({ permission: "billing.create", needs: "billing.view" });
  });
});

describe("pages and menus", () => {
  it("describes every permission in exactly one group", () => {
    expect(PERMISSION_GROUPS.flatMap((g) => g.permissions).sort()).toEqual([...ALL_PERMISSIONS].sort());
  });

  it("links only to pages the role can open", () => {
    expect(canOpenPage(defaults.receptionist, "/billing/invoices/123")).toBe(true);
    expect(canOpenPage(defaults.receptionist, "/expenses?q=rent")).toBe(false);
    expect(canOpenPage(defaults.accountant, "/appointments")).toBe(false);
    expect(canOpenPage(defaults.accountant, "/settings/export")).toBe(true);
    expect(canOpenPage(defaults.dentist, "/settings")).toBe(false);
    expect(canOpenPage([], "/")).toBe(true);
    expect(NAV_ITEMS.filter((item) => canOpenPage(ALL_PERMISSIONS, item.href))).toHaveLength(NAV_ITEMS.length);
  });

  it("offers everyone some quick action, and each opens for whoever sees it", () => {
    for (const role of CONFIGURABLE_ROLES) {
      const actions = QUICK_ACTIONS.filter((a) => defaults[role].includes(a.permission));
      expect(actions.length, role).toBeGreaterThan(0);
      for (const action of actions) expect(canOpenPage(defaults[role], action.href), `${role}: ${action.label}`).toBe(true);
    }
  });

  it("opens reports by permission", () => {
    const user = (role: keyof typeof defaults) => ({ permissions: defaults[role] });
    expect([canOpenReport(user("accountant"), "financial"), canOpenReport(user("dentist"), "financial"), canOpenReport(user("dentist"), "patients"), canOpenReport(user("receptionist"), "closing")]).toEqual([true, false, true, false]);
  });
});
