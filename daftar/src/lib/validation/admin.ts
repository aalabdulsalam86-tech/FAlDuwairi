import { z } from "zod";
import { isIsoDate } from "@/lib/finance/period";
import { moneyField } from "./common";
import { COUPON_CODE_RE, PAID_PLAN_IDS } from "./billing";
import { TICKET_STATUSES } from "./support";

/**
 * Platform admin inputs. Field error messages are keys of the errors messages, or of admin (prefixed "form.").
 * Every admin change needs a reason, which goes to the audit log with the admin's id.
 */

export const reasonField = z.string().trim().min(1, "requiredField").min(10, "form.reasonShort").max(500, "tooLong");

const intField = (min: number, max: number) =>
  z
    .union([z.string(), z.number()])
    .transform((v, ctx) => {
      const n = typeof v === "number" ? v : Number.parseInt(v.trim(), 10);
      if (!Number.isInteger(n) || String(n) !== String(v).trim().replace(/^0+(?=\d)/, "")) {
        ctx.addIssue({ code: "custom", message: "form.wholeNumber" });
        return z.NEVER;
      }
      if (n < min || n > max) {
        ctx.addIssue({ code: "custom", message: "form.outOfRange" });
        return z.NEVER;
      }
      return n;
    });

const optionalInt = (min: number, max: number) =>
  z.preprocess((v) => (v === "" || v === null || v === undefined ? null : v), intField(min, max).nullable());

const optionalDate = z.preprocess(
  (v) => (v === "" || v === undefined ? null : v),
  z
    .string()
    .nullable()
    .refine((v) => v === null || isIsoDate(v), "invalidDate"),
);

export const suspendBusinessSchema = z.object({
  businessId: z.string().uuid(),
  suspend: z.boolean(),
  reason: reasonField,
});

export const disableUserSchema = z.object({
  userId: z.string().uuid(),
  disable: z.boolean(),
  reason: reasonField,
});

export const extendTrialSchema = z.object({
  subscriptionId: z.string().uuid(),
  days: intField(1, 90),
  reason: reasonField,
});

export const compPlanSchema = z.object({
  ownerId: z.string().uuid(),
  planId: z.enum(PAID_PLAN_IDS),
  days: intField(1, 366),
  reason: reasonField,
});

export const COUPON_DURATIONS = ["once", "repeating", "forever"] as const;

export const couponSchema = z
  .object({
    code: z
      .string()
      .trim()
      .transform((v) => v.toUpperCase())
      .refine((v) => COUPON_CODE_RE.test(v), "form.couponCode"),
    kind: z.enum(["percent", "amount"]),
    percentOff: optionalInt(1, 100),
    amountOff: moneyField("KWD"),
    duration: z.enum(COUPON_DURATIONS),
    durationMonths: optionalInt(1, 36),
    plans: z.array(z.enum(PAID_PLAN_IDS)).max(3).default([]),
    validFrom: optionalDate,
    validUntil: optionalDate,
    maxRedemptions: optionalInt(1, 1_000_000),
    isActive: z.boolean().default(true),
  })
  .superRefine((v, ctx) => {
    if (v.kind === "percent" && v.percentOff === null) ctx.addIssue({ code: "custom", path: ["percentOff"], message: "requiredField" });
    if (v.kind === "amount" && (v.amountOff === null || v.amountOff === 0)) {
      ctx.addIssue({ code: "custom", path: ["amountOff"], message: "positiveNumber" });
    }
    if (v.duration === "repeating" && v.durationMonths === null) ctx.addIssue({ code: "custom", path: ["durationMonths"], message: "requiredField" });
    if (v.validFrom && v.validUntil && v.validUntil < v.validFrom) ctx.addIssue({ code: "custom", path: ["validUntil"], message: "form.dateOrder" });
  });
export type CouponInput = z.infer<typeof couponSchema>;

export const ANNOUNCEMENT_LEVELS = ["info", "warning", "critical"] as const;

export const announcementSchema = z
  .object({
    titleAr: z.string().trim().min(1, "requiredField").max(120, "tooLong"),
    titleEn: z.string().trim().min(1, "requiredField").max(120, "tooLong"),
    bodyAr: z.string().trim().min(1, "requiredField").max(600, "tooLong"),
    bodyEn: z.string().trim().min(1, "requiredField").max(600, "tooLong"),
    level: z.enum(ANNOUNCEMENT_LEVELS),
    startsOn: optionalDate,
    endsOn: optionalDate,
    publish: z.boolean().default(false),
  })
  .superRefine((v, ctx) => {
    if (v.startsOn && v.endsOn && v.endsOn < v.startsOn) ctx.addIssue({ code: "custom", path: ["endsOn"], message: "form.dateOrder" });
  });

export const staffReplySchema = z.object({
  body: z.string().trim().min(1, "requiredField").max(8000, "tooLong"),
  status: z.enum(TICKET_STATUSES).default("pending"),
});

export const ticketStatusSchema = z.enum(TICKET_STATUSES);

/** Kuwait has no daylight saving time: local midnight is 21:00 UTC the day before. */
export function kuwaitDayStart(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00+03:00`);
}

export function kuwaitDayEnd(isoDate: string): Date {
  return new Date(kuwaitDayStart(isoDate).getTime() + 86_400_000);
}
