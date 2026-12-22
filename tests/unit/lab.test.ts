import { describe, expect, it } from "vitest";
import { isLate, labStage, labWorkInText, labWorkName } from "@/lib/lab";

const TODAY = "2026-12-22";
const order = { dueOn: "2026-12-21", receivedOn: null, fittedOn: null, cancelledAt: null };

describe("where lab work is", () => {
  it("follows from its dates", () => {
    expect(labStage(order)).toBe("at_lab");
    expect(labStage({ ...order, receivedOn: "2026-12-20" })).toBe("back");
    expect(labStage({ ...order, receivedOn: "2026-12-20", fittedOn: "2026-12-21" })).toBe("fitted");
    expect(labStage({ ...order, receivedOn: "2026-12-20", cancelledAt: new Date() })).toBe("cancelled");
  });

  it("is late from the day after it was due, for as long as the laboratory has it", () => {
    expect(isLate(order, TODAY)).toBe(true);
    expect(isLate({ ...order, dueOn: TODAY }, TODAY)).toBe(false);
    expect(isLate({ ...order, receivedOn: TODAY }, TODAY)).toBe(false);
    expect(isLate({ ...order, cancelledAt: new Date() }, TODAY)).toBe(false);
  });
});

describe("the name of lab work", () => {
  it("includes its teeth in the clinic's numbering", () => {
    expect(labWorkName({ work: "Bridge", toothNumbers: ["36", "37"] }, "FDI")).toBe("Bridge (36, 37)");
    expect(labWorkName({ work: "Bridge", toothNumbers: ["36"] }, "Universal")).toBe("Bridge (19)");
    expect(labWorkName({ work: "Night guard", toothNumbers: [] }, "FDI")).toBe("Night guard");
  });

  it("reads naturally inside a message", () => {
    expect(labWorkInText("Zirconia crown")).toBe("zirconia crown");
    expect(labWorkInText("PFM crown")).toBe("PFM crown");
    expect(labWorkInText("e-max veneers")).toBe("e-max veneers");
  });
});
