import { describe, expect, it } from "vitest";
import { ACTIVE_STATUSES, APPOINTMENT_STATUSES, nextPatient, scheduleWindow, TRANSITIONS, type AppointmentStatus } from "@/lib/appointments";
import { layoutLanes } from "@/lib/calendar";
import { describeProcedure, fileProblem } from "@/lib/documents";
import { detectUploadType, formatFileSize, isImage } from "@/lib/files";
import { expiryAlert, formatStock, isCorrection, isStockIn, stockAlert } from "@/lib/inventory";
import { followUpDisplayStatus } from "@/lib/labels";
import { ARCHES, formatSurfaces, formatTeeth, isTooth, toothKind, toothLabel, toothName } from "@/lib/teeth";

describe("teeth", () => {
  const permanent = [...ARCHES.permanent.upper, ...ARCHES.permanent.lower];
  const primary = [...ARCHES.primary.upper, ...ARCHES.primary.lower];

  it("has 32 permanent and 20 primary teeth, each once", () => {
    expect([permanent.length, primary.length, new Set([...permanent, ...primary]).size]).toEqual([32, 20, 52]);
    expect([isTooth("19"), isTooth("00"), isTooth("56"), isTooth("8")]).toEqual([false, false, false, false]);
  });

  it("converts to Universal numbers without repeating one", () => {
    // Around the mouth: upper right to upper left, then lower left to lower right.
    const around = [...ARCHES.permanent.upper, ...[...ARCHES.permanent.lower].reverse()];
    expect(around.map((t) => toothLabel(t, "Universal"))).toEqual(Array.from({ length: 32 }, (_, i) => String(i + 1)));
    const milk = [...ARCHES.primary.upper, ...[...ARCHES.primary.lower].reverse()];
    expect(milk.map((t) => toothLabel(t, "Universal")).join("")).toBe("ABCDEFGHIJKLMNOPQRST");
    expect([toothLabel("36", "FDI"), toothLabel("36", "Universal"), toothLabel("11", "Universal")]).toEqual(["36", "19", "8"]);
  });

  it("names teeth and lists them in chart order", () => {
    expect([toothName("36"), toothName("63"), toothKind("36"), toothKind("74")]).toEqual(["Lower left first molar", "Upper left primary canine", "molar", "molar"]);
    expect(formatTeeth(["36", "11", "18"], "FDI")).toBe("18, 11, 36");
    expect(formatSurfaces(["D", "M", "O"])).toBe("MOD");
  });
});

describe("stock", () => {
  it("warns at the minimum, not below it only", () => {
    expect([stockAlert("5", "5"), stockAlert("5.01", "5"), stockAlert("0", "5"), stockAlert("0", "0"), stockAlert("1", "0")]).toEqual(["low", null, "out", "out", null]);
  });

  it("writes quantities with the unit in the singular or plural, and the clinic's own units as they are", () => {
    expect([formatStock("1.00", "box"), formatStock("21.00", "box"), formatStock("0", "piece"), formatStock("250", "ml"), formatStock("2", "tray")]).toEqual(["1 box", "21 boxes", "0 pieces", "250 ml", "2 tray"]);
  });

  it("warns about stock on hand that expires within 30 days", () => {
    const on = (expiry: string | null, stock = "3") => expiryAlert(expiry, stock, "2026-12-22");
    expect([on("2026-12-21"), on("2026-12-22"), on("2027-01-21"), on("2027-01-22"), on(null), on("2026-12-01", "0")]).toEqual(["expired", "expiring", "expiring", null, null, null]);
  });

  it("knows which movements add stock and which correct it", () => {
    expect([isStockIn("purchase"), isStockIn("usage"), isStockIn("return")]).toEqual([true, false, false]);
    expect([isCorrection("adjustment_out"), isCorrection("damaged")]).toEqual([true, false]);
  });
});

describe("appointments", () => {
  it("only moves between known statuses, and never out of completed", () => {
    expect(TRANSITIONS.completed).toEqual([]);
    for (const [from, to] of Object.entries(TRANSITIONS)) for (const next of to) expect(APPOINTMENT_STATUSES, `${from} → ${next}`).toContain(next);
    expect(ACTIVE_STATUSES).not.toContain("cancelled");
  });

  const at = (status: AppointmentStatus, hour: number) => ({ status, endsAt: new Date(Date.UTC(2026, 11, 22, hour)) });

  it("shows the part of a long day around the first open appointment", () => {
    const day = ["completed", "completed", "completed", "scheduled", "scheduled", "scheduled"].map((s, i) => at(s as AppointmentStatus, i));
    expect(scheduleWindow(day, 3)).toEqual(day.slice(2, 5));
    expect(scheduleWindow(day.slice(0, 3), 2)).toEqual(day.slice(1, 3));
    expect(scheduleWindow(day, 10)).toEqual(day);
    expect(scheduleWindow([], 5)).toEqual([]);
  });

  it("expects whoever is waiting first, then the next booking still to come", () => {
    const now = new Date(Date.UTC(2026, 11, 22, 12));
    expect(nextPatient([at("scheduled", 13), at("arrived", 14)], now)?.status).toBe("arrived");
    expect(nextPatient([at("scheduled", 11), at("confirmed", 13)], now)?.status).toBe("confirmed");
    expect(nextPatient([at("scheduled", 11), at("completed", 13)], now)).toBeNull();
  });

  it("places overlapping appointments side by side", () => {
    const lanes = layoutLanes([
      { id: "a", start: 600, end: 660 },
      { id: "b", start: 630, end: 690 },
      { id: "c", start: 660, end: 700 },
      { id: "d", start: 720, end: 750 },
    ]);
    expect(lanes.map((e) => [e.id, e.lane, e.lanes])).toEqual([["a", 0, 2], ["b", 1, 2], ["c", 0, 2], ["d", 0, 1]]);
  });

  it("shows a pending follow-up as overdue once its day has passed", () => {
    const status = (dueDate: string, stored = "pending") => followUpDisplayStatus({ status: stored, dueDate }, "2026-12-22");
    expect(status("2026-12-21")).toBe("overdue");
    expect(status("2026-12-21", "completed")).toBe("completed");
    expect(status("2026-12-23")).not.toBe("overdue");
  });
});

describe("uploaded files", () => {
  const bytes = (...head: (number | string)[]) => new Uint8Array(head.flatMap((h) => (typeof h === "string" ? [...h].map((c) => c.charCodeAt(0)) : [h])));

  it("recognises a file by its content, not its name", () => {
    expect(detectUploadType(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe("image/jpeg");
    expect(detectUploadType(bytes(0x89, "PNG\r\n", 0x1a, "\n"))).toBe("image/png");
    expect(detectUploadType(bytes("RIFF", 1, 2, 3, 4, "WEBP"))).toBe("image/webp");
    expect(detectUploadType(bytes("%PDF-1.7"))).toBe("application/pdf");
  });

  it("refuses web pages, SVG, archives, programs and empty files", () => {
    for (const content of ["<!DOCTYPE html>", "<svg xmlns=", "PK\x03\x04", "MZ", "RIFF1234AVI ", "GIF89a", ""]) expect(detectUploadType(bytes(content)), content).toBeNull();
  });

  it("keeps treatment photos to images", () => {
    expect(fileProblem("photo_before", "application/pdf")).toMatch(/must be images/);
    expect(fileProblem("photo_after", "image/webp")).toBeNull();
    expect(fileProblem("xray", "application/pdf")).toBeNull();
    expect([isImage("image/png"), isImage("application/pdf")]).toEqual([true, false]);
  });

  it("writes sizes and names the procedure a file belongs to", () => {
    expect([900, 2048, 10 * 1024 * 1024, 1.5 * 1024 * 1024].map(formatFileSize)).toEqual(["900 B", "2 KB", "10 MB", "1.5 MB"]);
    expect(describeProcedure({ name: "Root Canal Treatment", performedOn: "2026-12-21", teeth: ["36"] }, "FDI")).toBe("21 Dec 2026 · Root Canal Treatment · Tooth 36");
    expect(describeProcedure({ name: "Scaling & Polishing", performedOn: "2026-12-21", teeth: [] }, "FDI")).toBe("21 Dec 2026 · Scaling & Polishing");
  });
});
