/**
 * Pure billing rules (no I/O), shared by the billing service, the webhook handler, the cron job and tests.
 * Money is always integer minor units; never floats.
 */
import { addDays, addMonths, addYears } from "date-fns";
import { applyBasisPoints, divRound } from "@/lib/money";
import { GRACE_DAYS, type PlanLimits } from "@/lib/entitlements";
import type { BillingInterval } from "./types";

export interface PlanRow {
  id: string;
  nameAr: string;
  nameEn: string;
  priceMonthlyMinor: number;
  priceYearlyMinor: number;
  currency: string;
  limits: Partial<PlanLimits>;
  features: string[];
  isPublic: boolean;
  sort: number;
}

export function priceFor(plan: Pick<PlanRow, "priceMonthlyMinor" | "priceYearlyMinor">, interval: BillingInterval): number {
  return interval === "year" ? plan.priceYearlyMinor : plan.priceMonthlyMinor;
}

/** What one month costs on average, for MRR (yearly price / 12, rounded half away from zero). */
export function monthlyEquivalentMinor(plan: Pick<PlanRow, "priceMonthlyMinor" | "priceYearlyMinor">, interval: BillingInterval): number {
  return interval === "year" ? divRound(plan.priceYearlyMinor, 12) : plan.priceMonthlyMinor;
}

export function addInterval(date: Date, interval: BillingInterval, count = 1): Date {
  return interval === "year" ? addYears(date, count) : addMonths(date, count);
}

// ---------------------------------------------------------------------------
// Coupons
// ---------------------------------------------------------------------------

export interface CouponRow {
  id: string;
  code: string;
  percentOff: number | null;
  amountOffMinor: number | null;
  duration: "once" | "repeating" | "forever";
  durationMonths: number | null;
  maxRedemptions: number | null;
  redeemedCount: number;
  validFrom: Date | null;
  validUntil: Date | null;
  appliesToPlans: string[];
  isActive: boolean;
}

export const COUPON_PROBLEMS = ["not_found", "inactive", "not_started", "expired", "max_redeemed", "plan_not_eligible", "already_used"] as const;
export type CouponProblem = (typeof COUPON_PROBLEMS)[number];

/** Null when the coupon can be redeemed now for this plan by this owner. */
export function checkCoupon(
  coupon: CouponRow | null,
  opts: { planId: string; now: Date; alreadyRedeemed: boolean },
): CouponProblem | null {
  if (!coupon) return "not_found";
  if (!coupon.isActive) return "inactive";
  const t = opts.now.getTime();
  if (coupon.validFrom && coupon.validFrom.getTime() > t) return "not_started";
  if (coupon.validUntil && coupon.validUntil.getTime() <= t) return "expired";
  if (coupon.appliesToPlans.length > 0 && !coupon.appliesToPlans.includes(opts.planId)) return "plan_not_eligible";
  if (opts.alreadyRedeemed) return "already_used";
  if (coupon.maxRedemptions !== null && coupon.redeemedCount >= coupon.maxRedemptions) return "max_redeemed";
  return null;
}

/** Discount in minor units, never more than the amount. */
export function couponDiscount(coupon: Pick<CouponRow, "percentOff" | "amountOffMinor">, amountMinor: number): number {
  const raw = coupon.percentOff !== null ? applyBasisPoints(amountMinor, coupon.percentOff * 100) : (coupon.amountOffMinor ?? 0);
  return Math.max(0, Math.min(amountMinor, raw));
}

/** For later payments: does a coupon redeemed at `redeemedAt` still discount a payment made at `now`? */
export function couponStillApplies(coupon: Pick<CouponRow, "duration" | "durationMonths" | "isActive">, redeemedAt: Date, now: Date): boolean {
  if (!coupon.isActive) return false;
  if (coupon.duration === "forever") return true;
  if (coupon.duration === "repeating" && coupon.durationMonths) return addMonths(redeemedAt, coupon.durationMonths).getTime() > now.getTime();
  return false;
}

export function normalizeCouponCode(code: string | null | undefined): string | null {
  const c = (code ?? "").trim().toUpperCase();
  return c === "" ? null : c;
}

// ---------------------------------------------------------------------------
// Subscriptions
// ---------------------------------------------------------------------------

export type SubStatus = "trialing" | "active" | "past_due" | "canceled" | "expired";

export interface SubscriptionRow {
  id: string;
  ownerId: string;
  planId: string;
  status: SubStatus;
  billingInterval: BillingInterval;
  currentPeriodStart: Date;
  currentPeriodEnd: Date | null;
  trialEndsAt: Date | null;
  graceUntil: Date | null;
  cancelAtPeriodEnd: boolean;
  canceledAt: Date | null;
  couponId: string | null;
  provider: string | null;
  scheduledPlanId: string | null;
  scheduledInterval: BillingInterval | null;
}

export type PlanAction =
  /** This is the plan (and interval) you have now. */
  | "current"
  /** Pay now on the provider's page; the new plan starts as soon as the payment is confirmed. */
  | "checkout"
  /** Takes effect at the end of the paid period; nothing is charged now. */
  | "schedule"
  /** Free while a paid period runs: cancel at period end. */
  | "cancel"
  /** Nothing to do (e.g. Free during a trial: the trial simply ends). */
  | "none";

/**
 * What choosing `target` means for an owner whose current subscription is `current` (null = none / Free).
 * Upgrades and monthly→yearly switches are paid now; downgrades and yearly→monthly wait for the period end.
 */
export function planAction(
  current: Pick<SubscriptionRow, "planId" | "status" | "billingInterval" | "scheduledPlanId"> | null,
  target: Pick<PlanRow, "id" | "sort">,
  targetInterval: BillingInterval,
  plans: ReadonlyMap<string, Pick<PlanRow, "sort">>,
): PlanAction {
  const isFree = target.id === "free";
  if (!current || current.status === "expired" || current.status === "canceled") return isFree ? "current" : "checkout";
  if (current.status === "trialing") return isFree ? "none" : "checkout";
  if (current.status === "past_due") return isFree ? "none" : "checkout";
  // active
  if (isFree) return "cancel";
  const currentSort = plans.get(current.planId)?.sort ?? 0;
  if (target.id === current.planId) {
    if (targetInterval === current.billingInterval) return "current";
    return targetInterval === "year" ? "checkout" : "schedule";
  }
  return target.sort > currentSort ? "checkout" : "schedule";
}

/** The paid period bought by a successful payment. Paying early renews from the end of the current period. */
export function paidPeriod(
  current: Pick<SubscriptionRow, "planId" | "status" | "billingInterval" | "currentPeriodEnd" | "trialEndsAt"> | null,
  planId: string,
  interval: BillingInterval,
  now: Date,
): { start: Date; end: Date; graceUntil: Date } {
  let start = now;
  let end: Date;
  if (
    current?.status === "active" &&
    current.planId === planId &&
    current.billingInterval === interval &&
    current.currentPeriodEnd &&
    current.currentPeriodEnd.getTime() > now.getTime()
  ) {
    start = current.currentPeriodEnd;
    end = addInterval(start, interval);
  } else if (current?.status === "trialing" && current.trialEndsAt && current.trialEndsAt.getTime() > now.getTime()) {
    // Paying during the trial keeps the remaining trial days.
    end = addInterval(current.trialEndsAt, interval);
  } else {
    end = addInterval(now, interval);
  }
  return { start, end, graceUntil: addDays(end, GRACE_DAYS) };
}

export type CronTransition =
  | { kind: "trial_expired"; status: "expired" }
  | { kind: "canceled_at_period_end"; status: "canceled" }
  | { kind: "scheduled_change"; status: "past_due" | "expired"; planId: string; interval: BillingInterval; graceUntil: Date }
  | { kind: "past_due"; status: "past_due"; graceUntil: Date }
  | { kind: "grace_ended"; status: "expired" };

/** The status change the billing cron applies to one subscription at `now`, or null when none is due. */
export function cronTransition(sub: SubscriptionRow, now: Date): CronTransition | null {
  const t = now.getTime();
  if (sub.status === "trialing") {
    return sub.trialEndsAt && sub.trialEndsAt.getTime() <= t ? { kind: "trial_expired", status: "expired" } : null;
  }
  if (sub.status === "active") {
    if (!sub.currentPeriodEnd || sub.currentPeriodEnd.getTime() > t) return null;
    if (sub.cancelAtPeriodEnd || sub.scheduledPlanId === "free") return { kind: "canceled_at_period_end", status: "canceled" };
    const graceUntil = sub.graceUntil ?? addDays(sub.currentPeriodEnd, GRACE_DAYS);
    if (sub.scheduledPlanId) {
      return {
        kind: "scheduled_change",
        status: graceUntil.getTime() > t ? "past_due" : "expired",
        planId: sub.scheduledPlanId,
        interval: sub.scheduledInterval ?? sub.billingInterval,
        graceUntil,
      };
    }
    if (graceUntil.getTime() <= t) return { kind: "grace_ended", status: "expired" };
    return { kind: "past_due", status: "past_due", graceUntil };
  }
  if (sub.status === "past_due") {
    return !sub.graceUntil || sub.graceUntil.getTime() <= t ? { kind: "grace_ended", status: "expired" } : null;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Usage vs limits (for downgrade warnings)
// ---------------------------------------------------------------------------

export const LIMIT_METRICS = ["ordersPerMonth", "products", "users", "businesses"] as const;
export type LimitMetric = (typeof LIMIT_METRICS)[number];
export type Usage = Record<LimitMetric, number>;

/** Metrics where current usage is above the plan's limit (null limit = unlimited). */
export function overLimits(usage: Usage, limits: Partial<PlanLimits>): { metric: LimitMetric; used: number; limit: number }[] {
  const out: { metric: LimitMetric; used: number; limit: number }[] = [];
  for (const metric of LIMIT_METRICS) {
    const limit = limits[metric];
    if (limit !== null && limit !== undefined && usage[metric] > limit) out.push({ metric, used: usage[metric], limit });
  }
  return out;
}

/** Features the current plan has that the target plan lacks. */
export function lostFeatures(currentFeatures: readonly string[], targetFeatures: readonly string[]): string[] {
  const keep = new Set(targetFeatures);
  return currentFeatures.filter((f) => !keep.has(f));
}
