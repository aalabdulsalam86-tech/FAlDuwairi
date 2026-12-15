import { describe, expect, it } from "vitest";
import { buildDemoPlan, DEMO_PRODUCTS } from "@/lib/demo/plan";
import { calculateOrderAmounts, summarizePayments } from "@/lib/finance";
import { isDemoPhone } from "@/lib/phone";

describe("demo business plan", () => {
  const today = "2026-12-15";
  const plan = buildDemoPlan(today);

  it("matches the specified size and products", () => {
    expect(plan.customers).toHaveLength(60);
    expect(plan.orders).toHaveLength(250);
    expect(DEMO_PRODUCTS.map((p) => p.priceMinor)).toEqual([12000, 8500, 6000, 25000, 4500, 15000]);
  });

  it("is deterministic", () => {
    const again = buildDemoPlan(today);
    expect(again.orders.map((o) => o.amounts.totalMinor)).toEqual(plan.orders.map((o) => o.amounts.totalMinor));
  });

  it("uses only fictional, non-contactable phone numbers", () => {
    for (const c of plan.customers) expect(isDemoPhone(c.phone)).toBe(true);
    expect(new Set(plan.customers.map((c) => c.phone)).size).toBe(60);
  });

  it("covers the last 90 days plus upcoming deliveries", () => {
    const dates = plan.orders.map((o) => o.orderDate).sort();
    expect(dates[0]! >= "2026-09-17").toBe(true);
    expect(dates.at(-1)! <= today).toBe(true);
    expect(plan.orders.some((o) => o.deliveryDate > today)).toBe(true);
  });

  it("includes every situation the demo should show", () => {
    const statuses = new Set(plan.orders.map((o) => o.status));
    for (const s of ["completed", "cancelled", "returned", "confirmed"] as const) expect(statuses.has(s)).toBe(true);
    expect(plan.orders.some((o) => o.summary.paymentStatus === "partially_paid")).toBe(true);
    expect(plan.orders.some((o) => o.payments.some((p) => p.kind === "refund"))).toBe(true);
    expect(plan.orders.some((o) => o.status === "completed" && o.summary.outstandingMinor > 0)).toBe(true);
    expect(plan.expenses.length).toBeGreaterThan(20);
    expect(plan.stock.length).toBeGreaterThan(0);
  });

  it("derives every amount with the shared finance rules (nothing hard-coded)", () => {
    for (const o of plan.orders) {
      const a = calculateOrderAmounts({
        items: o.items.map((i) => ({ quantity: i.quantity, unitPriceMinor: i.unitPriceMinor, unitCostMinor: i.unitCostMinor })),
        discountMinor: o.discountMinor,
        deliveryFeeMinor: o.deliveryFeeMinor,
        customizationCostMinor: o.customizationCostMinor,
        packagingCostMinor: o.packagingCostMinor,
        courierCostMinor: o.courierCostMinor,
        processingFeeMinor: o.processingFeeMinor,
      });
      expect(o.amounts.totalMinor).toBe(a.totalMinor);
      const s = summarizePayments({
        totalMinor: a.totalMinor,
        status: o.status,
        payments: o.payments.map((p) => ({ kind: p.kind, amountMinor: p.amountMinor, status: "succeeded", refundReason: p.refundReason })),
      });
      expect(o.summary).toEqual(s);
      expect(o.discountMinor).toBeLessThanOrEqual(a.subtotalMinor);
      // Refunds never exceed what was collected.
      const paid = o.payments.filter((p) => p.kind === "payment").reduce((x, p) => x + p.amountMinor, 0);
      const refunded = o.payments.filter((p) => p.kind === "refund").reduce((x, p) => x + p.amountMinor, 0);
      expect(refunded).toBeLessThanOrEqual(paid);
      for (const p of o.payments) expect(p.paidOn <= today).toBe(true);
    }
  });

  it("leaves non-negative stock for tracked products", () => {
    for (const p of DEMO_PRODUCTS.filter((x) => x.trackInventory)) {
      const added = plan.stock.filter((m) => m.productKey === p.key).reduce((a, m) => a + m.delta, 0);
      const sold = plan.orders
        .filter((o) => !["pending", "cancelled", "returned"].includes(o.status))
        .reduce((a, o) => a + o.items.filter((i) => i.productKey === p.key).reduce((s, i) => s + i.quantity, 0), 0);
      expect(added - sold).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("demo stock targets", () => {
  it("ends each tracked product at its planned stock level", () => {
    const plan = buildDemoPlan("2026-12-15");
    const finalStock = (key: string) =>
      plan.stock.filter((m) => m.productKey === key).reduce((a, m) => a + m.delta, 0) -
      plan.orders
        .filter((o) => !["pending", "cancelled", "returned"].includes(o.status))
        .reduce((a, o) => a + o.items.filter((i) => i.productKey === key).reduce((s, i) => s + i.quantity, 0), 0);
    expect(finalStock("brownies_box")).toBe(14);
    expect(finalStock("cookies_box")).toBe(5);
    expect(finalStock("gift_box")).toBe(9);
  });
});
