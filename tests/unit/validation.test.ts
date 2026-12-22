import { describe, expect, it } from "vitest";
import { z } from "zod";
import { amount, checkbox, formToObject, isPrintable, listOf, optionalAmount, optionalEmail, optionalPhone, optionalText, phone, quantity, refineLineDiscount, requiredDate, requiredText, requiredTime, stockLevel, stockQuantity } from "@/lib/validation";

const accepts = (schema: z.ZodType, value: unknown) => schema.safeParse(value).success;

describe("amounts", () => {
  it("reads what staff type, with or without separators", () => {
    expect(amount().parse("15,000")).toBe("15000");
    expect(amount().parse(" 1250.50 ")).toBe("1250.50");
    expect(amount().parse(0)).toBe("0");
    expect(optionalAmount().parse("")).toBeNull();
    expect(optionalAmount().parse(undefined)).toBeNull();
  });

  it.each(["", "abc", "-5", "1.234", "1e5", "0x10", "Infinity", "NaN", "12345678901234", "15000 PKR"])("refuses %j", (value) => {
    expect(accepts(amount(), value)).toBe(false);
  });

  it("never lets malformed text reach the calculation", () => {
    const line = z.object({ quantity: z.number(), unitPrice: amount(), discountKind: z.enum(["percent", "fixed"]).nullable(), discountValue: optionalAmount() }).superRefine(refineLineDiscount);
    const problems = (value: unknown) => line.safeParse(value).error?.issues.map((i) => [i.path.join("."), i.message]);
    expect(problems({ quantity: 1, unitPrice: "abc", discountKind: "fixed", discountValue: "10" })).toEqual([["unitPrice", "Enter a valid amount"]]);
    expect(problems({ quantity: 2, unitPrice: "100", discountKind: "fixed", discountValue: "200.01" })).toEqual([["discountValue", "More than the price"]]);
    expect(problems({ quantity: 1, unitPrice: "100", discountKind: "percent", discountValue: "101" })).toEqual([["discountValue", "At most 100%"]]);
    expect(problems({ quantity: 1, unitPrice: "100", discountKind: "percent", discountValue: "" })).toEqual([["discountValue", "Enter the discount"]]);
    expect(problems({ quantity: 2, unitPrice: "100", discountKind: "fixed", discountValue: "200" })).toBeUndefined();
  });
});

describe("quantities", () => {
  it("reads stock with up to two decimals", () => {
    expect(stockQuantity().parse("1,250.5")).toBe("1250.5");
    expect(stockLevel().parse("0")).toBe("0");
    expect(accepts(stockQuantity(), "0")).toBe(false);
    expect(accepts(stockQuantity(), "1.234")).toBe(false);
    expect(accepts(stockLevel(), "-1")).toBe(false);
    expect(accepts(quantity(), "0")).toBe(false);
  });
});

describe("text, contact details and dates", () => {
  it("trims, and treats blank as nothing", () => {
    expect(requiredText().parse("  Ahmed Khan ")).toBe("Ahmed Khan");
    expect(accepts(requiredText(), "   ")).toBe(false);
    expect(accepts(requiredText(5), "123456")).toBe(false);
    expect(optionalText().parse("   ")).toBeNull();
    expect(optionalEmail().parse("")).toBeNull();
    expect(optionalPhone().parse(" ")).toBeNull();
  });

  it("knows phone numbers and email addresses", () => {
    expect(["0334-3538315", "+92 334 3538315", "(021) 34567890"].every((v) => accepts(phone(), v))).toBe(true);
    expect(["12345", "0334-ABC", "----------", ""].some((v) => accepts(phone(), v))).toBe(false);
    expect(accepts(optionalEmail(), "patient@example.com")).toBe(true);
    expect(accepts(optionalEmail(), "patient@")).toBe(false);
  });

  it("refuses dates and times that do not exist", () => {
    expect(accepts(requiredDate(), "2026-02-30")).toBe(false);
    expect(accepts(requiredTime(), "25:00")).toBe(false);
  });

  it("knows which characters the printed documents have", () => {
    expect(isPrintable("Müller & Söhne – “café” €5\nline two")).toBe(true);
    expect(["عارفین", "🙂", "→", "−5"].some(isPrintable)).toBe(false);
  });
});

describe("forms", () => {
  it("turns form data into an object", () => {
    const data = new FormData();
    data.set("name", "Ahmed");
    data.append("days", "1");
    data.append("days", "2");
    data.set("$ACTION_ID_abc", "x");
    expect(formToObject(data)).toEqual({ name: "Ahmed", days: ["1", "2"] });
  });

  it("reads checkboxes and groups of them", () => {
    expect([checkbox().parse("on"), checkbox().parse(undefined), checkbox().parse("false")]).toEqual([true, false, false]);
    const list = listOf(z.enum(["cash", "card"]));
    expect([list.parse(undefined), list.parse("cash"), list.parse(["cash", "card"])]).toEqual([[], ["cash"], ["cash", "card"]]);
    expect(accepts(list, "cheque")).toBe(false);
  });
});
