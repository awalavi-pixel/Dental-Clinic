import Decimal from "decimal.js";

/**
 * All money arithmetic goes through decimal.js — never JavaScript floats — and is rounded to
 * 2 decimal places, half-up, at each line. Values travel as strings ("15000.00") to and from
 * Postgres numeric(14,2) columns.
 */
const Money = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

export type MoneyInput = string | number | Decimal;
export type DiscountKind = "percent" | "fixed";
export type DiscountInput = { kind: DiscountKind; value: MoneyInput } | null;

export function money(value: MoneyInput | null | undefined): Decimal {
  return new Money(value ?? 0);
}

export function round(value: Decimal): Decimal {
  return value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

/** Serialises for a numeric(14,2) column. */
export function toDb(value: Decimal): string {
  return round(value).toFixed(2);
}

export function sum(values: MoneyInput[]): Decimal {
  return values.reduce<Decimal>((acc, v) => acc.plus(money(v)), money(0));
}

export function discountAmount(base: Decimal, discount: DiscountInput): Decimal {
  if (!discount) return money(0);
  const value = money(discount.value);
  if (value.isNegative()) throw new Error("A discount cannot be negative.");
  if (discount.kind === "percent") {
    if (value.greaterThan(100)) throw new Error("A percentage discount cannot exceed 100%.");
    return round(base.times(value).dividedBy(100));
  }
  if (value.greaterThan(base)) throw new Error("A fixed discount cannot exceed the amount it applies to.");
  return round(value);
}

export type LineInput = { quantity: number; unitPrice: MoneyInput; discount: DiscountInput };

export type LineCalculation = { gross: Decimal; discount: Decimal; net: Decimal };

export type InvoiceCalculation = {
  lines: LineCalculation[];
  subtotal: Decimal;
  itemDiscountTotal: Decimal;
  invoiceDiscountAmount: Decimal;
  discountTotal: Decimal;
  total: Decimal;
};

/**
 * subtotal            = Σ quantity × unit price
 * item discounts      = Σ per-line discount (on that line's gross)
 * invoice discount    = applied to (subtotal − item discounts)
 * total               = subtotal − item discounts − invoice discount
 */
export function calculateInvoice(lines: LineInput[], invoiceDiscount: DiscountInput): InvoiceCalculation {
  if (lines.length === 0) throw new Error("An invoice needs at least one item.");
  const calculated = lines.map((line) => {
    if (!Number.isInteger(line.quantity) || line.quantity < 1) throw new Error("Quantity must be a whole number of at least 1.");
    const unitPrice = money(line.unitPrice);
    if (unitPrice.isNegative()) throw new Error("Unit price cannot be negative.");
    const gross = round(unitPrice.times(line.quantity));
    const discount = discountAmount(gross, line.discount);
    return { gross, discount, net: gross.minus(discount) };
  });
  const subtotal = sum(calculated.map((l) => l.gross));
  const itemDiscountTotal = sum(calculated.map((l) => l.discount));
  const afterItems = subtotal.minus(itemDiscountTotal);
  const invoiceDiscountAmount = discountAmount(afterItems, invoiceDiscount);
  return {
    lines: calculated,
    subtotal,
    itemDiscountTotal,
    invoiceDiscountAmount,
    discountTotal: itemDiscountTotal.plus(invoiceDiscountAmount),
    total: afterItems.minus(invoiceDiscountAmount),
  };
}

export type InvoicePaymentState = { balance: Decimal; status: "unpaid" | "partially_paid" | "paid" };

export function paymentState(total: MoneyInput, paid: MoneyInput): InvoicePaymentState {
  const t = money(total);
  const p = money(paid);
  if (p.isNegative()) throw new Error("Amount paid cannot be negative.");
  if (p.greaterThan(t)) throw new Error("Amount paid cannot exceed the invoice total.");
  const balance = t.minus(p);
  if (balance.isZero()) return { balance, status: "paid" };
  return { balance, status: p.isZero() ? "unpaid" : "partially_paid" };
}

const formatters = new Map<string, Intl.NumberFormat>();
function numberFormat(decimals: number) {
  const key = String(decimals);
  let f = formatters.get(key);
  if (!f) {
    f = new Intl.NumberFormat("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    formatters.set(key, f);
  }
  return f;
}

/** "PKR 15,000" — decimals are shown only when the amount has paisa. */
export function formatMoney(value: MoneyInput | null | undefined, currency = "PKR"): string {
  const v = round(money(value));
  const sign = v.isNegative() ? "−" : "";
  return `${sign}${currency} ${formatAmount(v.abs())}`;
}

/** "15,000" — the amount without the currency, for tables that name it once in a heading. */
export function formatAmount(value: MoneyInput | null | undefined): string {
  const v = round(money(value));
  const decimals = v.isInteger() ? 0 : 2;
  const sign = v.isNegative() ? "−" : "";
  return `${sign}${numberFormat(decimals).format(v.abs().toNumber())}`;
}

/**
 * Figures for stat tiles and chart axes: in full under 10,000 ("9,500"), compact from there ("12.5K",
 * "4.2M"). `always` compacts every value from 1,000 up, so all ticks of an axis that reaches 10,000
 * share one style.
 */
export function formatCompact(value: MoneyInput, options: { always?: boolean } = {}): string {
  const n = money(value).toNumber();
  const abs = Math.abs(n);
  const sign = n < 0 ? "−" : "";
  if (abs < 1_000 || (abs < 10_000 && !options.always)) return `${sign}${numberFormat(0).format(Math.round(abs))}`;
  const inThousands = shorten(abs / 1_000);
  // 999,950 rounds up to 1,000K, which reads as 1M.
  return `${sign}${inThousands < 1_000 ? `${inThousands}K` : `${shorten(abs / 1_000_000)}M`}`;
}

/** Three figures at most: "12.5", "999". */
function shorten(value: number): number {
  return Number(value.toFixed(value >= 100 ? 0 : 1));
}

export function formatNumber(value: number | string): string {
  return numberFormat(0).format(Number(value));
}

/** A share between 0 and 1 (or a change, which may be negative) as a whole percentage; tiny shares show as "<1%". */
export function formatPercent(share: number): string {
  if (share > 0 && share < 0.005) return "<1%";
  return `${share < 0 ? "−" : ""}${numberFormat(0).format(Math.round(Math.abs(share) * 100))}%`;
}

/** The change from `previous` to `current` as a share of `previous`; null when there was nothing to compare with. */
export function relativeChange(current: MoneyInput, previous: MoneyInput): number | null {
  const before = money(previous);
  return before.greaterThan(0) ? money(current).minus(before).dividedBy(before).toNumber() : null;
}

const quantityFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

/** Stock quantities: up to 2 decimal places, without trailing zeros ("12", "2.5"). */
export function formatQuantity(value: MoneyInput): string {
  return quantityFormat.format(money(value).toNumber());
}
