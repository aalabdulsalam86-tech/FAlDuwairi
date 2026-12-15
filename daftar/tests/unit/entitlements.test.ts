import { describe, expect, it } from "vitest";
import { hasFeature, resolveEntitlements, withinLimit, type SubscriptionSnapshot } from "@/lib/entitlements";

const now = new Date("2026-06-15T12:00:00Z");
const day = 86_400_000;
const business: SubscriptionSnapshot = {
  planId: "business",
  status: "trialing",
  trialEndsAt: new Date(now.getTime() + 5 * day),
  currentPeriodEnd: null,
  graceUntil: null,
  limits: { ordersPerMonth: null, products: null, users: 3, businesses: 1 },
  features: ["dashboard", "expenses", "profit", "inventory", "unknown_feature"],
  isDemo: false,
};

describe("entitlements", () => {
  it("no subscription means Free", () => {
    const e = resolveEntitlements(null, now);
    expect(e.planId).toBe("free");
    expect(e.limits.ordersPerMonth).toBe(20);
    expect(hasFeature(e, "expenses")).toBe(false);
    expect(hasFeature(e, "export")).toBe(true);
  });
  it("active trial grants the trial plan and counts days", () => {
    const e = resolveEntitlements(business, now);
    expect(e.planId).toBe("business");
    expect(e.isTrial).toBe(true);
    expect(e.trialDaysLeft).toBe(5);
    expect(e.limits.ordersPerMonth).toBeNull();
    expect(hasFeature(e, "inventory")).toBe(true);
    expect([...e.features]).not.toContain("unknown_feature");
  });
  it("expired trial falls back to Free without touching data", () => {
    const e = resolveEntitlements({ ...business, trialEndsAt: new Date(now.getTime() - day) }, now);
    expect(e.planId).toBe("free");
    expect(e.status).toBe("expired");
  });
  it("past due keeps the plan only during grace", () => {
    const pastDue = { ...business, status: "past_due" as const, trialEndsAt: null };
    expect(resolveEntitlements({ ...pastDue, graceUntil: new Date(now.getTime() + day) }, now)).toMatchObject({
      planId: "business",
      inGracePeriod: true,
    });
    expect(resolveEntitlements({ ...pastDue, graceUntil: new Date(now.getTime() - day) }, now).planId).toBe("free");
    expect(resolveEntitlements({ ...pastDue, graceUntil: null }, now).planId).toBe("free");
  });
  it("active plan ends at period end unless in grace", () => {
    const active = { ...business, status: "active" as const, trialEndsAt: null };
    expect(resolveEntitlements({ ...active, currentPeriodEnd: new Date(now.getTime() + day) }, now).planId).toBe("business");
    expect(resolveEntitlements({ ...active, currentPeriodEnd: new Date(now.getTime() - day) }, now).planId).toBe("free");
    expect(
      resolveEntitlements(
        { ...active, currentPeriodEnd: new Date(now.getTime() - day), graceUntil: new Date(now.getTime() + day) },
        now,
      ),
    ).toMatchObject({ planId: "business", inGracePeriod: true });
  });
  it("canceled means Free", () => {
    expect(resolveEntitlements({ ...business, status: "canceled" }, now).planId).toBe("free");
  });
  it("demo businesses are unrestricted", () => {
    const e = resolveEntitlements({ ...business, isDemo: true, status: "canceled" }, now);
    expect(e.limits.ordersPerMonth).toBeNull();
    expect(hasFeature(e, "reports")).toBe(true);
  });
  it("limits", () => {
    expect(withinLimit(20, 19)).toBe(true);
    expect(withinLimit(20, 20)).toBe(false);
    expect(withinLimit(null, 1_000_000)).toBe(true);
  });
});
