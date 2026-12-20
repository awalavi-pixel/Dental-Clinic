/** Billing constants shared by forms and server code. */
export const PAYMENT_METHODS = ["cash", "bank_transfer", "card", "jazzcash", "easypaisa", "other"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const DISCOUNT_KINDS = ["percent", "fixed"] as const;

export const PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export type Priority = (typeof PRIORITIES)[number];
