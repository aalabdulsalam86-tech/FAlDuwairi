export const ORDER_STATUSES = [
  "draft",
  "pending",
  "confirmed",
  "preparing",
  "ready",
  "out_for_delivery",
  "completed",
  "cancelled",
  "returned",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** Statuses that count as open work (not draft, not finished). */
export const OPEN_ORDER_STATUSES: readonly OrderStatus[] = [
  "pending",
  "confirmed",
  "preparing",
  "ready",
  "out_for_delivery",
];

export const PAYMENT_STATUSES = [
  "unpaid",
  "partially_paid",
  "paid",
  "partially_refunded",
  "refunded",
  "overpaid",
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const PAYMENT_METHODS = [
  "cash",
  "knet",
  "bank_transfer",
  "payment_link",
  "credit_card",
  "debit_card",
  "apple_pay",
  "other",
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/**
 * Why money went back to the customer. "return" and "compensation" are sales allowances:
 * they reduce what the customer owes and the recognised sale. "overpayment" and
 * "cancellation" only return money; they do not change the sale.
 */
export const REFUND_REASONS = ["return", "compensation", "overpayment", "cancellation", "other"] as const;
export type RefundReason = (typeof REFUND_REASONS)[number];
export const ALLOWANCE_REASONS: readonly RefundReason[] = ["return", "compensation"];

export type PaymentKind = "payment" | "refund";
export type PaymentRecordStatus = "succeeded" | "pending" | "failed" | "voided";

export interface PaymentRecord {
  kind: PaymentKind;
  amountMinor: number;
  status: PaymentRecordStatus;
  refundReason?: RefundReason | null;
}
