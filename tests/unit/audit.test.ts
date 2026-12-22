import { describe, expect, it } from "vitest";
import { AUDIT_AREA_KEYS, auditHref, closedEntities, entitiesOf, entityLabel, fieldName, fieldWords, formatChange, listChanges } from "@/lib/audit";
import { ALL_PERMISSIONS, permissionsByRole } from "@/lib/permissions";

const roles = permissionsByRole({});
const DENTIST = "0b5c3b52-9d5e-4c43-8a55-0f3f3f3f3f3f";
const context = { timeZone: "Asia/Karachi", names: new Map([[DENTIST, "Dr. Maryam Khan"]]) };

describe("who may read what the log says", () => {
  it("hides clinical entries from everyone without access to medical records", () => {
    for (const role of ["receptionist", "accountant", "manager"] as const) {
      expect(closedEntities(roles[role])).toEqual(expect.arrayContaining(["medical_history", "treatment_record", "prescription", "dental_chart", "treatment_plan"]));
    }
    expect(closedEntities(roles.dentist)).not.toContain("treatment_record");
    expect(closedEntities(ALL_PERMISSIONS)).toEqual([]);
  });

  it("hides money from roles without access to it", () => {
    expect(closedEntities(["patients.view"])).toEqual(expect.arrayContaining(["invoice", "payment", "expense", "closing"]));
  });

  it("puts every kind of record in one area", () => {
    const all = AUDIT_AREA_KEYS.flatMap(entitiesOf);
    expect(new Set(all).size).toBe(all.length);
    expect(all.every((entity) => entityLabel(entity).length > 0)).toBe(true);
  });
});

describe("where an entry leads", () => {
  it("opens the record itself, its patient's tab or a list", () => {
    expect(auditHref({ entityType: "invoice", entityId: "i1", patientId: "p1" })).toBe("/billing/invoices/i1");
    expect(auditHref({ entityType: "treatment_record", entityId: "t1", patientId: "p1" })).toBe("/patients/p1?tab=visits");
    expect(auditHref({ entityType: "closing", entityId: "2026-12-22", patientId: null })).toBe("/reports?tab=closing&date=2026-12-22");
    expect(auditHref({ entityType: "document", entityId: "d1", patientId: null })).toBeNull();
  });
});

describe("what changed", () => {
  it("lists changed fields, recorded values and the differences of a whole edited record", () => {
    expect(listChanges({ phone: { from: "0300", to: "0301" }, reason: "Duplicate" })).toEqual([
      { field: "phone", from: "0300", to: "0301" },
      { field: "reason", to: "Duplicate" },
    ]);
    expect(listChanges({ before: { total: "100.00", note: null }, after: { total: "90.00", note: null }, reason: "Discount" })).toEqual([
      { field: "total", from: "100.00", to: "90.00" },
      { field: "reason", to: "Discount" },
    ]);
    expect(listChanges(null)).toEqual([]);
  });

  it("names fields in words", () => {
    expect(fieldName("standardPrice")).toBe("Standard price");
    expect(fieldWords("dentistId")).toBe("dentist");
    expect(fieldWords("cnic")).toBe("CNIC");
  });

  it("writes values as people read them", () => {
    const write = (value: unknown, field = "value") => formatChange(field, value, context);
    expect(write("15000.00")).toBe("15,000");
    expect(write("2026-12-22")).toBe("22 Dec 2026");
    expect(write("2026-12-22T06:30:00.000Z")).toBe("22 Dec 2026, 11:30 AM");
    expect(write(DENTIST)).toBe("Dr. Maryam Khan");
    expect(write("bank_transfer")).toBe("bank transfer");
    expect([write(true), write(null), write(""), write([])]).toEqual(["Yes", "—", "—", "—"]);
    expect(write(["cash", "card"])).toBe("cash, card");
    expect(write([{ description: "Filling", discount: null }, { description: "X-Ray" }])).toBe("Description: Filling; Description: X-Ray");
    expect(write([1, 2, 3, 4, 5, 6], "workingDays")).toBe("Monday to Saturday");
    expect(write([1440, 120], "reminderOffsetsMinutes")).toBe("1 day, 2 hours");
  });
});
