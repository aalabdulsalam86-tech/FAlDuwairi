import { beforeAll, describe, expect, it, vi } from "vitest";
import { computeSignature, safeEqual, signatureHeader, verifySignature, SIGNATURE_HEADER } from "@/server/billing/signature";
import { buildSandboxDelivery, normalizeSandboxEvent, verifySandboxDelivery } from "@/server/billing/sandbox";
import { BillingProviderUnavailableError, WebhookSignatureError } from "@/server/billing/types";
import {
  addInterval,
  checkCoupon,
  couponDiscount,
  couponStillApplies,
  cronTransition,
  lostFeatures,
  monthlyEquivalentMinor,
  normalizeCouponCode,
  overLimits,
  paidPeriod,
  planAction,
  priceFor,
  type CouponRow,
  type SubscriptionRow,
} from "@/server/billing/logic";
import { checkoutInputSchema, sandboxOutcomeSchema } from "@/lib/validation/billing";

const SECRET = "test-webhook-secret-0123456789";
const NOW = new Date("2026-12-15T10:00:00Z");
const DAY = 86_400_000;

describe("webhook signatures", () => {
  const body = JSON.stringify({ id: "evt_12345678", type: "payment.succeeded" });

  it("accepts a fresh, correct signature", () => {
    expect(verifySignature(SECRET, body, signatureHeader(SECRET, body, NOW), NOW)).toBe("ok");
  });

  it("rejects a wrong secret, a tampered body and a missing or malformed header", () => {
    expect(verifySignature(SECRET, body, signatureHeader("another-secret-0123456789", body, NOW), NOW)).toBe("mismatch");
    expect(verifySignature(SECRET, `${body} `, signatureHeader(SECRET, body, NOW), NOW)).toBe("mismatch");
    expect(verifySignature(SECRET, body, null, NOW)).toBe("missing");
    expect(verifySignature(SECRET, body, "v1=abc", NOW)).toBe("malformed");
    expect(verifySignature(SECRET, body, `t=${Math.floor(NOW.getTime() / 1000)}`, NOW)).toBe("malformed");
  });

  it("rejects timestamps outside the 5-minute tolerance, in both directions", () => {
    const old = new Date(NOW.getTime() - 301_000);
    const future = new Date(NOW.getTime() + 301_000);
    expect(verifySignature(SECRET, body, signatureHeader(SECRET, body, old), NOW)).toBe("expired");
    expect(verifySignature(SECRET, body, signatureHeader(SECRET, body, future), NOW)).toBe("expired");
    expect(verifySignature(SECRET, body, signatureHeader(SECRET, body, new Date(NOW.getTime() - 299_000)), NOW)).toBe("ok");
  });

  it("signs the timestamp together with the body", () => {
    const t = Math.floor(NOW.getTime() / 1000);
    const sig = computeSignature(SECRET, t, body);
    // Same signature with another timestamp must fail (no replay with a fresh t).
    expect(verifySignature(SECRET, body, `t=${t + 10},v1=${sig}`, NOW)).toBe("mismatch");
    expect(verifySignature(SECRET, body, `t=${t},v1=${sig}`, NOW)).toBe("ok");
  });

  it("compares bearer secrets safely", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
    expect(safeEqual("", "x")).toBe(false);
  });
});

describe("sandbox deliveries", () => {
  it("builds a delivery that verifies and normalizes", () => {
    const { rawBody, headers } = buildSandboxDelivery(
      { type: "payment.succeeded", reference: "sbx_0123456789abcdef0123456789abcdef", amountMinor: 4990, currency: "KWD" },
      SECRET,
      NOW,
    );
    expect(headers.get(SIGNATURE_HEADER)).toMatch(/^t=\d+,v1=[0-9a-f]{64}$/);
    const event = verifySandboxDelivery({ rawBody, headers }, SECRET, NOW);
    expect(event).toMatchObject({
      type: "payment.succeeded",
      providerReference: "sbx_0123456789abcdef0123456789abcdef",
      amountMinor: 4990,
      currency: "KWD",
    });
    expect(event.eventId).toMatch(/^evt_sbx_/);
    expect(event.transactionId).toMatch(/^txn_sbx_/);
  });

  it("throws a signature error for a forged delivery", () => {
    const { rawBody, headers } = buildSandboxDelivery({ type: "payment.succeeded", reference: "sbx_x", amountMinor: 1, currency: "KWD" }, "wrong-secret-0123456789", NOW);
    expect(() => verifySandboxDelivery({ rawBody, headers }, SECRET, NOW)).toThrow(WebhookSignatureError);
  });

  it("maps unknown event types to 'unknown' and rejects bad payloads", () => {
    const e = normalizeSandboxEvent(JSON.stringify({ id: "evt_abcdefgh", type: "invoice.something", created: 1, data: {} }));
    expect(e.type).toBe("unknown");
    expect(e.providerReference).toBeNull();
    expect(() => normalizeSandboxEvent("not json")).toThrow(WebhookSignatureError);
    expect(() => normalizeSandboxEvent(JSON.stringify({ id: "x", type: "payment.succeeded" }))).toThrow(WebhookSignatureError);
  });
});

describe("unverified providers", () => {
  beforeAll(() => {
    vi.stubEnv("DATABASE_URL", "postgres://u:p@127.0.0.1:5432/db");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key-for-unit-tests-only");
    vi.stubEnv("MYFATOORAH_API_KEY", "not-a-real-key");
    vi.stubEnv("TAP_SECRET_KEY", "");
  });

  it("MyFatoorah and Tap refuse to take payments until the integration is verified", async () => {
    const { myFatoorahProvider } = await import("@/server/billing/myfatoorah");
    const { tapProvider } = await import("@/server/billing/tap");
    const input = {
      ownerId: "00000000-0000-0000-0000-000000000001",
      planId: "starter",
      interval: "month" as const,
      couponCode: null,
      amountMinor: 4990,
      currency: "KWD",
      successUrl: "http://localhost/ok",
      cancelUrl: "http://localhost/cancel",
      idempotencyKey: "00000000-0000-0000-0000-000000000002",
    };
    expect(myFatoorahProvider.enabled).toBe(false);
    expect(tapProvider.enabled).toBe(false);
    await expect(myFatoorahProvider.createCheckout(input)).rejects.toMatchObject({ reason: "not_verified" });
    await expect(tapProvider.createCheckout(input)).rejects.toMatchObject({ reason: "not_configured" });
    await expect(tapProvider.verifyWebhook({ rawBody: "{}", headers: new Headers() })).rejects.toBeInstanceOf(BillingProviderUnavailableError);
  });
});

describe("prices", () => {
  const plan = { priceMonthlyMinor: 4990, priceYearlyMinor: 49900 };
  it("picks the price for the interval and averages yearly prices per month in minor units", () => {
    expect(priceFor(plan, "month")).toBe(4990);
    expect(priceFor(plan, "year")).toBe(49900);
    expect(monthlyEquivalentMinor(plan, "month")).toBe(4990);
    expect(monthlyEquivalentMinor(plan, "year")).toBe(4158); // 49900 / 12 = 4158.33
    expect(Number.isInteger(monthlyEquivalentMinor({ priceMonthlyMinor: 0, priceYearlyMinor: 199900 }, "year"))).toBe(true);
  });
  it("adds calendar months and years", () => {
    expect(addInterval(new Date("2026-01-31T00:00:00Z"), "month").toISOString()).toBe("2026-02-28T00:00:00.000Z");
    expect(addInterval(new Date("2026-03-01T00:00:00Z"), "year").toISOString()).toBe("2027-03-01T00:00:00.000Z");
  });
});

describe("coupons", () => {
  const base: CouponRow = {
    id: "c1",
    code: "WELCOME",
    percentOff: 20,
    amountOffMinor: null,
    duration: "once",
    durationMonths: null,
    maxRedemptions: null,
    redeemedCount: 0,
    validFrom: null,
    validUntil: null,
    appliesToPlans: [],
    isActive: true,
  };
  const ok = { planId: "starter", now: NOW, alreadyRedeemed: false };

  it("accepts a valid coupon and explains every refusal", () => {
    expect(checkCoupon(base, ok)).toBeNull();
    expect(checkCoupon(null, ok)).toBe("not_found");
    expect(checkCoupon({ ...base, isActive: false }, ok)).toBe("inactive");
    expect(checkCoupon({ ...base, validFrom: new Date(NOW.getTime() + DAY) }, ok)).toBe("not_started");
    expect(checkCoupon({ ...base, validUntil: NOW }, ok)).toBe("expired");
    expect(checkCoupon({ ...base, appliesToPlans: ["pro"] }, ok)).toBe("plan_not_eligible");
    expect(checkCoupon({ ...base, appliesToPlans: ["starter"] }, ok)).toBeNull();
    expect(checkCoupon(base, { ...ok, alreadyRedeemed: true })).toBe("already_used");
    expect(checkCoupon({ ...base, maxRedemptions: 5, redeemedCount: 5 }, ok)).toBe("max_redeemed");
    expect(checkCoupon({ ...base, maxRedemptions: 5, redeemedCount: 4 }, ok)).toBeNull();
  });

  it("computes discounts in minor units, capped at the price", () => {
    expect(couponDiscount({ percentOff: 20, amountOffMinor: null }, 4990)).toBe(998);
    expect(couponDiscount({ percentOff: 15, amountOffMinor: null }, 4990)).toBe(749); // 748.5 rounds half away from zero
    expect(couponDiscount({ percentOff: 100, amountOffMinor: null }, 4990)).toBe(4990);
    expect(couponDiscount({ percentOff: null, amountOffMinor: 1000 }, 4990)).toBe(1000);
    expect(couponDiscount({ percentOff: null, amountOffMinor: 9000 }, 4990)).toBe(4990);
    expect(couponDiscount({ percentOff: null, amountOffMinor: null }, 4990)).toBe(0);
  });

  it("keeps repeating and forever coupons for later payments only while they last", () => {
    const redeemed = new Date("2026-10-01T00:00:00Z");
    expect(couponStillApplies({ duration: "once", durationMonths: null, isActive: true }, redeemed, NOW)).toBe(false);
    expect(couponStillApplies({ duration: "forever", durationMonths: null, isActive: true }, redeemed, NOW)).toBe(true);
    expect(couponStillApplies({ duration: "forever", durationMonths: null, isActive: false }, redeemed, NOW)).toBe(false);
    expect(couponStillApplies({ duration: "repeating", durationMonths: 3, isActive: true }, redeemed, NOW)).toBe(true);
    expect(couponStillApplies({ duration: "repeating", durationMonths: 2, isActive: true }, redeemed, NOW)).toBe(false);
  });

  it("normalizes codes", () => {
    expect(normalizeCouponCode("  welcome20 ")).toBe("WELCOME20");
    expect(normalizeCouponCode("   ")).toBeNull();
    expect(normalizeCouponCode(undefined)).toBeNull();
  });
});

const plans = new Map([
  ["free", { sort: 0 }],
  ["starter", { sort: 1 }],
  ["business", { sort: 2 }],
  ["pro", { sort: 3 }],
]);
const target = (id: string) => ({ id, sort: plans.get(id)!.sort });

function sub(over: Partial<SubscriptionRow> = {}): SubscriptionRow {
  return {
    id: "s1",
    ownerId: "o1",
    planId: "business",
    status: "active",
    billingInterval: "month",
    currentPeriodStart: new Date(NOW.getTime() - 10 * DAY),
    currentPeriodEnd: new Date(NOW.getTime() + 20 * DAY),
    trialEndsAt: null,
    graceUntil: null,
    cancelAtPeriodEnd: false,
    canceledAt: null,
    couponId: null,
    provider: "sandbox",
    scheduledPlanId: null,
    scheduledInterval: null,
    ...over,
  };
}

describe("plan changes", () => {
  it("without a subscription: paid plans need checkout, Free is current", () => {
    expect(planAction(null, target("free"), "month", plans)).toBe("current");
    expect(planAction(null, target("starter"), "month", plans)).toBe("checkout");
    expect(planAction(sub({ status: "expired" }), target("pro"), "year", plans)).toBe("checkout");
  });

  it("during a trial or grace period, Free just happens and paid plans need checkout", () => {
    expect(planAction(sub({ status: "trialing" }), target("free"), "month", plans)).toBe("none");
    expect(planAction(sub({ status: "trialing" }), target("starter"), "month", plans)).toBe("checkout");
    expect(planAction(sub({ status: "past_due" }), target("free"), "month", plans)).toBe("none");
    expect(planAction(sub({ status: "past_due" }), target("business"), "month", plans)).toBe("checkout");
  });

  it("when active: upgrades and monthly→yearly pay now; downgrades and yearly→monthly wait", () => {
    const s = sub();
    expect(planAction(s, target("business"), "month", plans)).toBe("current");
    expect(planAction(s, target("business"), "year", plans)).toBe("checkout");
    expect(planAction(s, target("pro"), "month", plans)).toBe("checkout");
    expect(planAction(s, target("starter"), "month", plans)).toBe("schedule");
    expect(planAction(s, target("free"), "month", plans)).toBe("cancel");
    expect(planAction(sub({ billingInterval: "year" }), target("business"), "month", plans)).toBe("schedule");
  });

  it("renewing early extends from the current period end", () => {
    const s = sub();
    const p = paidPeriod(s, "business", "month", NOW);
    expect(p.start).toEqual(s.currentPeriodEnd);
    expect(p.end).toEqual(addInterval(s.currentPeriodEnd!, "month"));
    expect(p.graceUntil.getTime() - p.end.getTime()).toBe(7 * DAY);
  });

  it("paying during a trial keeps the remaining trial days", () => {
    const trialEnds = new Date(NOW.getTime() + 5 * DAY);
    const p = paidPeriod(sub({ status: "trialing", trialEndsAt: trialEnds }), "starter", "month", NOW);
    expect(p.start).toEqual(NOW);
    expect(p.end).toEqual(addInterval(trialEnds, "month"));
  });

  it("an upgrade or a fresh subscription starts now", () => {
    expect(paidPeriod(sub(), "pro", "month", NOW).end).toEqual(addInterval(NOW, "month"));
    expect(paidPeriod(null, "starter", "year", NOW).end).toEqual(addInterval(NOW, "year"));
    expect(paidPeriod(sub({ status: "past_due", currentPeriodEnd: new Date(NOW.getTime() - DAY) }), "business", "month", NOW).start).toEqual(NOW);
  });
});

describe("billing cron transitions", () => {
  const past = new Date(NOW.getTime() - DAY);
  it("expires ended trials and leaves running ones alone", () => {
    expect(cronTransition(sub({ status: "trialing", trialEndsAt: past }), NOW)).toEqual({ kind: "trial_expired", status: "expired" });
    expect(cronTransition(sub({ status: "trialing", trialEndsAt: new Date(NOW.getTime() + DAY) }), NOW)).toBeNull();
  });

  it("moves an unpaid active subscription to past_due with a 7-day grace", () => {
    const t = cronTransition(sub({ currentPeriodEnd: past }), NOW);
    expect(t).toMatchObject({ kind: "past_due", status: "past_due" });
    expect(t && "graceUntil" in t ? t.graceUntil.getTime() : 0).toBe(past.getTime() + 7 * DAY);
    expect(cronTransition(sub(), NOW)).toBeNull();
  });

  it("ends canceled subscriptions at period end, including a scheduled move to Free", () => {
    expect(cronTransition(sub({ currentPeriodEnd: past, cancelAtPeriodEnd: true }), NOW)).toEqual({ kind: "canceled_at_period_end", status: "canceled" });
    expect(cronTransition(sub({ currentPeriodEnd: past, scheduledPlanId: "free" }), NOW)).toEqual({ kind: "canceled_at_period_end", status: "canceled" });
  });

  it("applies a scheduled downgrade at period end", () => {
    expect(cronTransition(sub({ currentPeriodEnd: past, scheduledPlanId: "starter", scheduledInterval: "year" }), NOW)).toMatchObject({
      kind: "scheduled_change",
      status: "past_due",
      planId: "starter",
      interval: "year",
    });
  });

  it("expires past_due subscriptions once the grace period is over", () => {
    expect(cronTransition(sub({ status: "past_due", graceUntil: past }), NOW)).toEqual({ kind: "grace_ended", status: "expired" });
    expect(cronTransition(sub({ status: "past_due", graceUntil: new Date(NOW.getTime() + DAY) }), NOW)).toBeNull();
    expect(cronTransition(sub({ currentPeriodEnd: new Date(NOW.getTime() - 8 * DAY) }), NOW)).toEqual({ kind: "grace_ended", status: "expired" });
  });

  it("is idempotent: the result of a transition needs no further change", () => {
    expect(cronTransition(sub({ status: "expired" }), NOW)).toBeNull();
    expect(cronTransition(sub({ status: "canceled", currentPeriodEnd: past }), NOW)).toBeNull();
    expect(cronTransition(sub({ status: "past_due", currentPeriodEnd: past, graceUntil: new Date(past.getTime() + 7 * DAY) }), NOW)).toBeNull();
  });
});

describe("downgrade warnings", () => {
  it("lists metrics above the target plan's limits (null = unlimited)", () => {
    const usage = { ordersPerMonth: 30, products: 25, users: 3, businesses: 1 };
    expect(overLimits(usage, { ordersPerMonth: 20, products: 25, users: 1, businesses: 1 })).toEqual([
      { metric: "ordersPerMonth", used: 30, limit: 20 },
      { metric: "users", used: 3, limit: 1 },
    ]);
    expect(overLimits(usage, { ordersPerMonth: null, products: null, users: 3, businesses: 1 })).toEqual([]);
  });
  it("lists features that would be lost", () => {
    expect(lostFeatures(["dashboard", "inventory", "team"], ["dashboard", "team"])).toEqual(["inventory"]);
  });
});

describe("billing input validation", () => {
  it("validates checkout input and coupon codes", () => {
    const ok = checkoutInputSchema.safeParse({ planId: "starter", interval: "year", couponCode: " welcome20 ", idempotencyKey: crypto.randomUUID() });
    expect(ok.success).toBe(true);
    expect(checkoutInputSchema.safeParse({ planId: "free", interval: "month", idempotencyKey: crypto.randomUUID() }).success).toBe(false);
    expect(checkoutInputSchema.safeParse({ planId: "starter", interval: "week", idempotencyKey: crypto.randomUUID() }).success).toBe(false);
    expect(checkoutInputSchema.safeParse({ planId: "starter", interval: "month", couponCode: "bad code!", idempotencyKey: crypto.randomUUID() }).success).toBe(false);
  });
  it("only accepts sandbox references in the expected format", () => {
    expect(sandboxOutcomeSchema.safeParse({ reference: `sbx_${"a".repeat(32)}`, outcome: "pay" }).success).toBe(true);
    expect(sandboxOutcomeSchema.safeParse({ reference: "sbx_123", outcome: "pay" }).success).toBe(false);
    expect(sandboxOutcomeSchema.safeParse({ reference: `sbx_${"a".repeat(32)}`, outcome: "refund" }).success).toBe(false);
  });
});
