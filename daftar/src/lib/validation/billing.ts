import { z } from "zod";

/** Daftar subscription billing (System A) inputs. Field error messages are keys of the errors or subscription messages. */

export const BILLING_INTERVALS = ["month", "year"] as const;
export const PAID_PLAN_IDS = ["starter", "business", "pro"] as const;
export const CHANGE_PLAN_IDS = ["free", "starter", "business", "pro"] as const;

export const COUPON_CODE_RE = /^[A-Z0-9_-]{3,32}$/;

export const couponCodeField = z
  .string()
  .max(64, "tooLong")
  .optional()
  .nullable()
  .transform((v) => (v && v.trim() ? v.trim().toUpperCase() : null))
  .refine((v) => v === null || COUPON_CODE_RE.test(v), "coupon.invalid_format");

export const checkoutInputSchema = z.object({
  planId: z.enum(PAID_PLAN_IDS),
  interval: z.enum(BILLING_INTERVALS),
  couponCode: couponCodeField,
  idempotencyKey: z.string().uuid(),
});
export type CheckoutInput = z.infer<typeof checkoutInputSchema>;

export const previewInputSchema = checkoutInputSchema.omit({ idempotencyKey: true });

export const scheduleChangeSchema = z.object({
  planId: z.enum(CHANGE_PLAN_IDS),
  interval: z.enum(BILLING_INTERVALS),
});
export type ScheduleChangeInput = z.infer<typeof scheduleChangeSchema>;

export const sandboxOutcomeSchema = z.object({
  reference: z.string().regex(/^sbx_[0-9a-f]{32}$/),
  outcome: z.enum(["pay", "fail"]),
});
