import { describe, expect, it } from "vitest";
import { hashPassword, passwordProblem, temporaryPassword, verifyPassword } from "@/lib/auth/password";
import { filteredHref, flatParams, ownPath, readDate, readEnum, readPage, readParam, readPeriod, readUuid } from "@/lib/search-params";
import { describeDevice, greetingName } from "@/lib/staff";
import { digits, formatList, initials, internationalNumber, pluralize } from "@/lib/utils";

describe("passwords", () => {
  it("stores a salted hash that only the right password matches", async () => {
    const [a, b] = await Promise.all([hashPassword("Karachi-2026"), hashPassword("Karachi-2026")]);
    expect(a).not.toBe(b);
    expect(a).not.toContain("Karachi");
    expect(await verifyPassword("Karachi-2026", a)).toBe(true);
    expect(await verifyPassword("karachi-2026", a)).toBe(false);
    await expect(verifyPassword("x", "md5$abc")).rejects.toThrow("Unsupported");
  }, 20_000);

  it("asks for length, letters and numbers", () => {
    expect(passwordProblem("short1")).toMatch(/at least 10/);
    expect(passwordProblem("onlyletters")).toMatch(/letters and numbers/);
    expect(passwordProblem("1234567890")).toMatch(/letters and numbers/);
    expect(passwordProblem("Karachi-2026")).toBeNull();
  });

  it("makes temporary passwords that pass, read easily and differ", () => {
    const made = Array.from({ length: 200 }, temporaryPassword);
    expect(new Set(made).size).toBe(200);
    for (const password of made) {
      expect(password).toMatch(/^[a-zA-Z2-9]{4}-[a-zA-Z2-9]{4}-[a-zA-Z2-9]{4}$/);
      expect(password).not.toMatch(/[0O1lIio]/);
      expect(passwordProblem(password)).toBeNull();
    }
  });
});

describe("names", () => {
  it("greets people as they are addressed", () => {
    expect(["Dr. Abdullah Arfeen", "Hina Siddiqui", "Mrs Ayesha Khan", "Dr."].map(greetingName)).toEqual(["Dr. Abdullah", "Hina", "Mrs Ayesha", "Dr."]);
    expect(["Dr. Abdullah Arfeen", "Hina", "Muhammad Ali Raza"].map(initials)).toEqual(["AA", "H", "MR"]);
  });

  it("names the device a session is on", () => {
    expect(describeDevice("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0")).toBe("Edge on Windows");
    expect(describeDevice("Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1")).toBe("Safari on iPhone");
    expect(describeDevice("Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36")).toBe("Chrome on Android");
    expect(describeDevice(null)).toBe("Unknown device");
  });
});

describe("text", () => {
  it("writes phone numbers for WhatsApp and SMS", () => {
    expect(["0334-3538315", "+92 334 3538315", "0092 334 3538315", "+44 20 7946 0000"].map(internationalNumber)).toEqual(["923343538315", "923343538315", "923343538315", "442079460000"]);
    expect(digits("(021) 345-678")).toBe("021345678");
  });

  it("counts and lists", () => {
    expect([pluralize(1, "visit"), pluralize(0, "visit"), pluralize(2, "entry", "entries")]).toEqual(["1 visit", "0 visits", "2 entries"]);
    expect([formatList([]), formatList(["Monday"]), formatList(["Monday", "Tuesday", "Friday"])]).toEqual(["", "Monday", "Monday, Tuesday and Friday"]);
  });
});

describe("the address bar", () => {
  it("only lets known values through", () => {
    const params = { q: ["  Ahmed ", "x"], status: "active", from: "2026-02-30", page: "-3", dentist: "1 or 1=1", empty: "" };
    expect(readParam(params, "q")).toBe("Ahmed");
    expect(readParam(params, "empty")).toBeUndefined();
    expect(readEnum(params, "status", ["active", "archived"])).toBe("active");
    expect(readEnum(params, "status", ["archived"])).toBeUndefined();
    expect(readDate(params, "from")).toBeUndefined();
    expect(readUuid(params, "dentist")).toBeUndefined();
    expect([readPage(params), readPage({ page: "4" }), readPage({ page: "2.5" })]).toEqual([1, 4, 1]);
    expect(flatParams({ q: ["a", "b"], page: "2" })).toEqual({ q: "a", page: "2" });
  });

  it("starts lists with the month of the chosen end, or this month, except while searching", () => {
    const today = "2026-12-22";
    expect(readPeriod({}, today)).toEqual({ from: "2026-12-01", to: today });
    expect(readPeriod({ from: "2026-10-05" }, today)).toEqual({ from: "2026-10-05", to: today });
    expect(readPeriod({ to: "2026-11-30" }, today)).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(readPeriod({}, today, true)).toEqual({ from: undefined, to: undefined });
    expect(readPeriod({ from: "2026-10-05" }, today, true)).toEqual({ from: "2026-10-05", to: undefined });
  });

  it("builds links that keep the filters and leave out the empty ones", () => {
    expect(filteredHref("/patients", {})).toBe("/patients");
    expect(filteredHref("/patients", { q: "Khan & Sons", page: undefined, status: "" })).toBe("/patients?q=Khan+%26+Sons");
  });

  it("never leads to another site after signing in", () => {
    for (const path of ["/", "/patients?q=Ahmed&page=2", "/billing/invoices/1#payments"]) expect(ownPath(path)).toBe(path);
    for (const link of ["https://example.com", "//example.com", "/\\example.com", "/\t/example.com", "javascript:alert(1)", "//[", "patients", "", undefined]) expect(ownPath(link), String(link)).toBe("/");
  });
});
