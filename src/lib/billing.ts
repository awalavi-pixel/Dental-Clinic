/** Billing constants shared by forms and server code. */
export const PAYMENT_METHODS = ["cash", "bank_transfer", "card", "jazzcash", "easypaisa", "other"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const DISCOUNT_KINDS = ["percent", "fixed"] as const;

export const PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export type Priority = (typeof PRIORITIES)[number];

export const INVOICE_STATUSES = ["unpaid", "partially_paid", "paid", "void"] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

/** Invoice list filters beyond the stored status: "open" has a balance, "overdue" is open past its due date. */
export const INVOICE_FILTERS = ["open", "overdue", ...INVOICE_STATUSES] as const;
export type InvoiceFilter = (typeof INVOICE_FILTERS)[number];
