import { describe, expect, it } from "vitest";
import {
  bucketsFor,
  buildInsights,
  INSIGHT_RULES,
  periodFromParams,
  resolveDashboardPeriod,
  sharePercent,
  trendGranularity,
  weekStart,
  zonedEndExclusive,
  zonedStart,
} from "@/lib/insights";

const TZ = "Asia/Kuwait";
// 16 Dec 2026, 00:40 in Kuwait (a Wednesday) is still 15 Dec in UTC.
const NOW = new Date("2026-12-15T21:40:00Z");

describe("dashboard periods (business time zone)", () => {
  it("today uses the Kuwait date, compared with yesterday", () => {
    const p = resolveDashboardPeriod("today", TZ, undefined, NOW);
    expect(p).toMatchObject({ from: "2026-12-16", to: "2026-12-16", previous: { from: "2026-12-15", to: "2026-12-15" }, days: 1 });
  });

  it("this week starts on Sunday and compares with the same days last week", () => {
    expect(weekStart("2026-12-16")).toBe("2026-12-13");
    expect(weekStart("2026-12-13")).toBe("2026-12-13");
    expect(weekStart("2026-12-19")).toBe("2026-12-13");
    const p = resolveDashboardPeriod("this_week", TZ, undefined, NOW);
    expect(p).toMatchObject({ from: "2026-12-13", to: "2026-12-16", previous: { from: "2026-12-06", to: "2026-12-09" }, days: 4 });
  });

  it("this month to date compares with the same days of last month", () => {
    const p = resolveDashboardPeriod("this_month", TZ, undefined, NOW);
    expect(p).toMatchObject({ from: "2026-12-01", to: "2026-12-16", previous: { from: "2026-11-01", to: "2026-11-16" } });
  });

  it("last month is the whole previous calendar month", () => {
    const p = resolveDashboardPeriod("last_month", TZ, undefined, NOW);
    expect(p.from).toBe("2026-11-01");
    expect(p.to).toBe("2026-11-30");
    expect(p.previous.from).toBe("2026-10-01");
  });

  it("last 30 and 90 days include today and compare with the window before", () => {
    const p30 = resolveDashboardPeriod("last30", TZ, undefined, NOW);
    expect(p30).toMatchObject({ from: "2026-11-17", to: "2026-12-16", previous: { from: "2026-10-18", to: "2026-11-16" }, days: 30 });
    const p90 = resolveDashboardPeriod("last90", TZ, undefined, NOW);
    expect(p90.days).toBe(90);
    expect(p90.previous.to).toBe("2026-09-17");
  });

  it("custom ranges are validated and capped at 366 days", () => {
    const p = resolveDashboardPeriod("custom", TZ, { from: "2026-12-01", to: "2026-12-10" }, NOW);
    expect(p).toMatchObject({ from: "2026-12-01", to: "2026-12-10", previous: { from: "2026-11-21", to: "2026-11-30" }, days: 10 });
    const long = resolveDashboardPeriod("custom", TZ, { from: "2020-01-01", to: "2026-12-10" }, NOW);
    expect(long.days).toBe(366);
    expect(long.to).toBe("2026-12-10");
  });

  it("reads URL parameters and falls back to this month", () => {
    expect(periodFromParams({}, TZ, NOW).preset).toBe("this_month");
    expect(periodFromParams({ period: "nope" }, TZ, NOW).preset).toBe("this_month");
    expect(periodFromParams({ period: "last30" }, TZ, NOW).days).toBe(30);
    const custom = periodFromParams({ period: "custom", from: "2026-12-05", to: "2026-12-01" }, TZ, NOW);
    expect(custom.from <= custom.to).toBe(true);
  });

  it("turns local dates into instants at Kuwait midnight", () => {
    expect(zonedStart("2026-12-16", TZ).toISOString()).toBe("2026-12-15T21:00:00.000Z");
    expect(zonedEndExclusive("2026-12-16", TZ).toISOString()).toBe("2026-12-16T21:00:00.000Z");
  });
});

describe("trend buckets", () => {
  it("daily up to about two months, weekly beyond", () => {
    expect(trendGranularity({ from: "2026-12-01", to: "2026-12-31" })).toBe("day");
    expect(trendGranularity({ from: "2026-09-18", to: "2026-12-16" })).toBe("week");
  });

  it("lists every bucket, including empty days", () => {
    expect(bucketsFor({ from: "2026-12-14", to: "2026-12-16" }, "day")).toEqual(["2026-12-14", "2026-12-15", "2026-12-16"]);
    expect(bucketsFor({ from: "2026-12-10", to: "2026-12-16" }, "week")).toEqual(["2026-12-06", "2026-12-13"]);
    expect(bucketsFor({ from: "2026-11-20", to: "2026-12-16" }, "month")).toEqual(["2026-11-01", "2026-12-01"]);
  });

  it("shares are rounded to one decimal and null without a whole", () => {
    expect(sharePercent(42, 67)).toBe(62.7);
    expect(sharePercent(1, 3)).toBe(33.3);
    expect(sharePercent(5, 0)).toBeNull();
  });
});

describe("insights", () => {
  it("gives nothing when no rule applies", () => {
    expect(buildInsights({})).toEqual([]);
    expect(
      buildInsights({
        sales: { currentMinor: 105_000, previousMinor: 100_000 },
        oldOutstanding: { count: 0, amountMinor: 0 },
        lowStock: { count: 0, names: [] },
        inactiveRepeat: { count: 0, days: 60 },
      }),
    ).toEqual([]);
  });

  it("reports a sales change only beyond the threshold, citing both amounts", () => {
    const [up] = buildInsights({ sales: { currentMinor: 1_426_000, previousMinor: 877_500 } });
    expect(up).toMatchObject({ key: "sales_up", tone: "positive" });
    expect(up?.values).toEqual({
      change: { type: "percent", value: 62.5 },
      current: { type: "money", minor: 1_426_000 },
      previous: { type: "money", minor: 877_500 },
    });
    const [down] = buildInsights({ sales: { currentMinor: 80_000, previousMinor: 100_000 } });
    expect(down).toMatchObject({ key: "sales_down", values: { change: { type: "percent", value: 20 } } });
    // No previous sales: no comparison, no fake 100%.
    expect(buildInsights({ sales: { currentMinor: 50_000, previousMinor: 0 } })).toEqual([]);
  });

  it("flags old unpaid balances with a link to the unpaid orders", () => {
    const [i] = buildInsights({ oldOutstanding: { count: 15, amountMinor: 206_500 } });
    expect(i).toMatchObject({
      key: "old_outstanding",
      href: "/app/orders?attention=unpaid",
      values: { count: { value: 15 }, amount: { minor: 206_500 }, days: { value: INSIGHT_RULES.outstandingDays } },
    });
  });

  it("prefers estimated orders over products without a cost", () => {
    expect(buildInsights({ missingCosts: { estimatedOrders: 2, completedOrders: 10, productsWithoutCost: 3 } })[0]?.key).toBe("missing_costs");
    expect(buildInsights({ missingCosts: { estimatedOrders: 0, completedOrders: 10, productsWithoutCost: 3 } })[0]?.key).toBe("products_without_cost");
    expect(buildInsights({ missingCosts: { estimatedOrders: 0, completedOrders: 10, productsWithoutCost: 0 } })).toEqual([]);
  });

  it("needs enough orders before calling a product or channel dominant", () => {
    const top = { name: "كيكة", revenueMinor: 400, totalRevenueMinor: 1000 };
    expect(buildInsights({ topProduct: { ...top, completedOrders: INSIGHT_RULES.topProductMinOrders - 1 } })).toEqual([]);
    expect(buildInsights({ topProduct: { ...top, completedOrders: INSIGHT_RULES.topProductMinOrders } })[0]).toMatchObject({
      key: "top_product",
      values: { share: { value: 40 } },
    });
    expect(buildInsights({ topProduct: { ...top, revenueMinor: 200, completedOrders: 50 } })).toEqual([]);

    expect(buildInsights({ channelMix: { channel: "instagram", orders: 7, totalOrders: 9 } })).toEqual([]);
    expect(buildInsights({ channelMix: { channel: "instagram", orders: 42, totalOrders: 67 } })[0]).toMatchObject({
      key: "channel_mix",
      values: { channel: { value: "instagram" }, share: { value: 62.7 }, count: { value: 42 }, total: { value: 67 } },
    });
    expect(buildInsights({ channelMix: { channel: "instagram", orders: 30, totalOrders: 67 } })).toEqual([]);
  });

  it("lists at most three low-stock names and caps the number of insights", () => {
    const [low] = buildInsights({ lowStock: { count: 5, names: ["a", "b", "c", "d", "e"] } });
    expect(low?.values.names).toEqual({ type: "list", items: ["a", "b", "c"] });
    const all = buildInsights({
      sales: { currentMinor: 200, previousMinor: 100 },
      oldOutstanding: { count: 1, amountMinor: 10 },
      missingCosts: { estimatedOrders: 1, completedOrders: 1, productsWithoutCost: 0 },
      lowStock: { count: 1, names: ["a"] },
      topProduct: { name: "x", revenueMinor: 90, totalRevenueMinor: 100, completedOrders: 50 },
      channelMix: { channel: "whatsapp", orders: 90, totalOrders: 100 },
      inactiveRepeat: { count: 4, days: 60 },
    });
    expect(all).toHaveLength(6);
    expect(buildInsights({ inactiveRepeat: { count: 4, days: 60 } })[0]).toMatchObject({ key: "inactive_repeat", href: "/app/customers" });
  });
});
