import { describe, expect, it } from "vitest";
import { calculateInvoice, discountAmount, formatAmount, formatCompact, formatMoney, formatPercent, formatQuantity, money, paymentState, relativeChange, round, sum, toDb, type DiscountInput } from "@/lib/money";

const percent = (value: string): DiscountInput => ({ kind: "percent", value });
const fixed = (value: string): DiscountInput => ({ kind: "fixed", value });

describe("decimal arithmetic", () => {
  it("adds without the errors of floating-point numbers", () => {
    expect(0.1 + 0.2).not.toBe(0.3);
    expect(toDb(sum(["0.1", "0.2"]))).toBe("0.30");
    expect(toDb(sum(Array(1000).fill("0.01")))).toBe("10.00");
    expect(toDb(sum(["999999999999.99", "0.01"]))).toBe("1000000000000.00");
  });

  it("rounds half a paisa up", () => {
    expect(toDb(money("1.005"))).toBe("1.01");
    expect(toDb(money("2.675"))).toBe("2.68");
    expect(toDb(money("2.6749"))).toBe("2.67");
    expect(round(money("10").dividedBy(3)).toString()).toBe("3.33");
  });
});

describe("discounts", () => {
  it.each([
    ["10% of 15,000", "15000", percent("10"), "1500.00"],
    ["33.33% of 100", "100", percent("33.33"), "33.33"],
    ["12.5% of 99.99", "99.99", percent("12.5"), "12.50"],
    ["100%", "4500", percent("100"), "4500.00"],
    ["a fixed amount", "15000", fixed("2500"), "2500.00"],
    ["a fixed amount equal to the price", "2500", fixed("2500"), "2500.00"],
    ["none", "15000", null, "0.00"],
  ])("%s", (_, base, discount, expected) => {
    expect(toDb(discountAmount(money(base), discount))).toBe(expected);
  });

  it("refuses more than the amount, more than 100% and negative values", () => {
    expect(() => discountAmount(money("1000"), fixed("1000.01"))).toThrow("cannot exceed the amount");
    expect(() => discountAmount(money("1000"), percent("100.01"))).toThrow("cannot exceed 100%");
    expect(() => discountAmount(money("1000"), fixed("-1"))).toThrow("cannot be negative");
  });
});

describe("invoice totals", () => {
  const figures = (c: ReturnType<typeof calculateInvoice>) => ({
    subtotal: toDb(c.subtotal),
    items: toDb(c.itemDiscountTotal),
    invoice: toDb(c.invoiceDiscountAmount),
    discounts: toDb(c.discountTotal),
    total: toDb(c.total),
  });

  it("adds up lines without discounts", () => {
    const c = calculateInvoice(
      [
        { quantity: 1, unitPrice: "15000", discount: null },
        { quantity: 3, unitPrice: "1250.50", discount: null },
      ],
      null,
    );
    expect(figures(c)).toEqual({ subtotal: "18751.50", items: "0.00", invoice: "0.00", discounts: "0.00", total: "18751.50" });
  });

  it("takes the invoice discount from what is left after the line discounts", () => {
    const c = calculateInvoice(
      [
        { quantity: 1, unitPrice: "20000", discount: percent("10") },
        { quantity: 2, unitPrice: "5000", discount: fixed("1000") },
      ],
      percent("10"),
    );
    // 30,000 − 2,000 − 1,000 = 27,000; 10% of that is 2,700.
    expect(figures(c)).toEqual({ subtotal: "30000.00", items: "3000.00", invoice: "2700.00", discounts: "5700.00", total: "24300.00" });
  });

  it("can come to nothing for treatment given free of charge", () => {
    expect(toDb(calculateInvoice([{ quantity: 1, unitPrice: "3000", discount: percent("100") }], null).total)).toBe("0.00");
  });

  it("refuses an empty invoice, part quantities, negative prices and a discount above the total", () => {
    expect(() => calculateInvoice([], null)).toThrow("at least one item");
    expect(() => calculateInvoice([{ quantity: 1.5, unitPrice: "100", discount: null }], null)).toThrow("whole number");
    expect(() => calculateInvoice([{ quantity: 0, unitPrice: "100", discount: null }], null)).toThrow("whole number");
    expect(() => calculateInvoice([{ quantity: 1, unitPrice: "-100", discount: null }], null)).toThrow("cannot be negative");
    expect(() => calculateInvoice([{ quantity: 1, unitPrice: "100", discount: null }], fixed("100.01"))).toThrow("cannot exceed");
  });

  it("agrees with whole-paisa arithmetic for 2,000 generated invoices", () => {
    // A small fixed-seed generator, so a failure can be repeated.
    let seed = 20261222;
    const next = (max: number) => (seed = (seed * 48271) % 2147483647) % max;
    const discountOf = (paisa: number): { input: DiscountInput; paisa: number } => {
      const kind = next(3);
      if (kind === 0) return { input: null, paisa: 0 };
      if (kind === 1) {
        const basisPoints = next(10001);
        // Half-up division in integers: (a × b + half) div 10,000.
        return { input: percent((basisPoints / 100).toFixed(2)), paisa: Number((BigInt(paisa) * BigInt(basisPoints) + 5000n) / 10000n) };
      }
      const amount = next(paisa + 1);
      return { input: fixed((amount / 100).toFixed(2)), paisa: amount };
    };
    for (let i = 0; i < 2000; i++) {
      let subtotal = 0;
      let items = 0;
      const lines = Array.from({ length: 1 + next(6) }, () => {
        const quantity = 1 + next(9);
        const unit = next(5_000_000);
        const discount = discountOf(quantity * unit);
        subtotal += quantity * unit;
        items += discount.paisa;
        return { quantity, unitPrice: (unit / 100).toFixed(2), discount: discount.input };
      });
      const whole = discountOf(subtotal - items);
      const c = calculateInvoice(lines, whole.input);
      const paisa = (v: typeof c.total) => v.times(100).toNumber();
      expect([paisa(c.subtotal), paisa(c.itemDiscountTotal), paisa(c.invoiceDiscountAmount), paisa(c.total)]).toEqual([subtotal, items, whole.paisa, subtotal - items - whole.paisa]);
    }
  });
});

describe("payment state", () => {
  it.each([
    ["nothing paid", "12000", "0", "12000.00", "unpaid"],
    ["part paid", "12000", "4500.50", "7499.50", "partially_paid"],
    ["all but one paisa", "12000", "11999.99", "0.01", "partially_paid"],
    ["paid in full", "12000", "12000", "0.00", "paid"],
    ["free of charge", "0", "0", "0.00", "paid"],
  ])("%s", (_, total, paid, balance, status) => {
    const state = paymentState(total, paid);
    expect([toDb(state.balance), state.status]).toEqual([balance, status]);
  });

  it("refuses more than the total and negative amounts", () => {
    expect(() => paymentState("100", "100.01")).toThrow("cannot exceed");
    expect(() => paymentState("100", "-1")).toThrow("cannot be negative");
  });
});

describe("display", () => {
  it("writes amounts as the clinic does", () => {
    expect(formatMoney("15000")).toBe("PKR 15,000");
    expect(formatMoney("15000.5")).toBe("PKR 15,000.50");
    expect(formatMoney("0")).toBe("PKR 0");
    expect(formatMoney(null)).toBe("PKR 0");
    expect(formatMoney("-1200")).toBe("−PKR 1,200");
    expect(formatMoney("99.999", "USD")).toBe("USD 100");
    expect(formatAmount("1234567.8")).toBe("1,234,567.80");
  });

  it("shortens large figures", () => {
    expect([500, 9_500, 12_500, 527_300, 960_000, 999_499, 999_950, 4_200_000].map((n) => formatCompact(n))).toEqual(["500", "9,500", "12.5K", "527K", "960K", "999K", "1M", "4.2M"]);
    expect(formatCompact(9_500, { always: true })).toBe("9.5K");
    expect(formatCompact(-12_500)).toBe("−12.5K");
  });

  it("writes shares, changes and quantities", () => {
    expect([0, 0.004, 0.255, 1, -0.1].map(formatPercent)).toEqual(["0%", "<1%", "26%", "100%", "−10%"]);
    expect(relativeChange("150", "100")).toBe(0.5);
    expect(relativeChange("50", "100")).toBe(-0.5);
    expect(relativeChange("50", "0")).toBeNull();
    expect(["12.00", "2.50", "1000"].map(formatQuantity)).toEqual(["12", "2.5", "1,000"]);
  });
});
