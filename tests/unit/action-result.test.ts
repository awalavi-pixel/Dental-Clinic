import { describe, expect, it, vi } from "vitest";
import { handleActionError, UserError } from "@/lib/action-result";

describe("what staff are told when an action fails", () => {
  it("names the field an expected refusal is about", () => {
    const message = "The follow-up date must be today or later.";
    expect(handleActionError(new UserError(message, "dueDate"))).toEqual({ ok: false, error: message, fieldErrors: { dueDate: [message] } });
    expect(handleActionError(new UserError("Patient not found."))).toEqual({ ok: false, error: "Patient not found.", fieldErrors: undefined });
  });

  it("translates a rule of the database, however deep the driver wrapped it", () => {
    const refused = Object.assign(new Error("duplicate key value"), { code: "23505", constraint: "staff_email_unique" });
    const failure = handleActionError(new Error("Failed query", { cause: refused }));
    expect(failure.error).toBe("Another staff member already uses this email address.");
    expect(failure.fieldErrors).toEqual({ email: [failure.error] });
  });

  it("logs anything unexpected and does not show its details", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const failure = handleActionError(new Error("connect ECONNREFUSED 10.0.0.5:5432"));
    expect(failure.error).not.toContain("10.0.0.5");
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
  });
});
