/**
 * Pure helpers for the dashboard and reports: reporting periods in the business time zone, chart buckets,
 * and deterministic insight rules. No database, no AI: every insight is computed from figures the caller
 * already loaded and cites those figures; an insight only appears when its data condition holds.
 */
import { TZDate } from "@date-fns/tz";
import { percentChange } from "@/lib/finance";
import { addDaysIso, eachDate, isIsoDate, resolvePeriod, todayInZone, type DateRange } from "@/lib/finance/period";
import { divRound } from "@/lib/money";

// ---------------------------------------------------------------------------
// Periods
// ---------------------------------------------------------------------------

export const DASHBOARD_PERIODS = ["today", "this_week", "this_month", "last_month", "last30", "last90", "custom"] as const;
export type DashboardPeriod = (typeof DASHBOARD_PERIODS)[number];
export const DEFAULT_DASHBOARD_PERIOD: DashboardPeriod = "this_month";
/** Longest custom range we aggregate in one go. */
export const MAX_RANGE_DAYS = 366;

export interface ResolvedPeriod extends DateRange {
  preset: DashboardPeriod;
  /** The previous equivalent period, for comparisons. */
  previous: DateRange;
  /** Number of days in the period (inclusive). */
  days: number;
}

export function isDashboardPeriod(value: unknown): value is DashboardPeriod {
  return typeof value === "string" && (DASHBOARD_PERIODS as readonly string[]).includes(value);
}

function dayNumber(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1) / 86_400_000;
}

/** Days between two ISO dates (b − a). */
export function daysBetween(a: string, b: string): number {
  return Math.round(dayNumber(b) - dayNumber(a));
}

/** 0 = Sunday … 6 = Saturday. */
export function weekday(iso: string): number {
  return new Date(dayNumber(iso) * 86_400_000).getUTCDay();
}

/** Weeks start on Sunday (the Kuwaiti working week). */
export function weekStart(iso: string): string {
  return addDaysIso(iso, -weekday(iso));
}

function rangeOf(from: string, to: string): DateRange {
  return { from, to };
}

function previousOf(range: DateRange): DateRange {
  const length = daysBetween(range.from, range.to) + 1;
  return rangeOf(addDaysIso(range.from, -length), addDaysIso(range.from, -1));
}

/**
 * Resolves a dashboard/report period in the business time zone, with the previous equivalent period.
 * "This week" and "this month" compare with the same number of days at the start of the previous week/month.
 */
export function resolveDashboardPeriod(
  preset: DashboardPeriod,
  timeZone: string,
  custom?: { from?: string | null; to?: string | null },
  now: Date = new Date(),
): ResolvedPeriod {
  const today = todayInZone(timeZone, now);
  let range: DateRange;
  let previous: DateRange;
  switch (preset) {
    case "today":
      range = rangeOf(today, today);
      previous = previousOf(range);
      break;
    case "this_week": {
      const from = weekStart(today);
      range = rangeOf(from, today);
      previous = rangeOf(addDaysIso(from, -7), addDaysIso(today, -7));
      break;
    }
    case "this_month":
    case "last_month": {
      const p = resolvePeriod(preset, timeZone, undefined, now);
      range = rangeOf(p.from, p.to);
      previous = p.previous;
      break;
    }
    case "last30":
    case "last90": {
      const length = preset === "last30" ? 30 : 90;
      range = rangeOf(addDaysIso(today, -(length - 1)), today);
      previous = previousOf(range);
      break;
    }
    case "custom": {
      const p = resolvePeriod(
        "custom",
        timeZone,
        { from: custom?.from && isIsoDate(custom.from) ? custom.from : undefined, to: custom?.to && isIsoDate(custom.to) ? custom.to : undefined },
        now,
      );
      let from = p.from;
      if (daysBetween(from, p.to) + 1 > MAX_RANGE_DAYS) from = addDaysIso(p.to, -(MAX_RANGE_DAYS - 1));
      range = rangeOf(from, p.to);
      previous = previousOf(range);
      break;
    }
  }
  return { preset, ...range, previous, days: daysBetween(range.from, range.to) + 1 };
}

/** Reads ?period=&from=&to= search params into a resolved period. */
export function periodFromParams(
  params: { period?: string | string[]; from?: string | string[]; to?: string | string[] },
  timeZone: string,
  now: Date = new Date(),
): ResolvedPeriod {
  const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
  const raw = one(params.period);
  const preset = isDashboardPeriod(raw) ? raw : DEFAULT_DASHBOARD_PERIOD;
  return resolveDashboardPeriod(preset, timeZone, { from: one(params.from), to: one(params.to) }, now);
}

/** First instant of a local calendar date in the business time zone. */
export function zonedStart(iso: string, timeZone: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(new TZDate(y ?? 1970, (m ?? 1) - 1, d ?? 1, 0, 0, 0, 0, timeZone).getTime());
}

/** Exclusive end instant of a local date range [from, to] in the business time zone. */
export function zonedEndExclusive(iso: string, timeZone: string): Date {
  return zonedStart(addDaysIso(iso, 1), timeZone);
}

export type Granularity = "day" | "week" | "month";

/** Daily points up to about two months, weekly beyond. */
export function trendGranularity(range: DateRange): Granularity {
  return daysBetween(range.from, range.to) + 1 <= 62 ? "day" : "week";
}

export function bucketKey(iso: string, granularity: Granularity): string {
  if (granularity === "week") return weekStart(iso);
  if (granularity === "month") return `${iso.slice(0, 7)}-01`;
  return iso;
}

/** Every bucket in a range, in order (so empty days still show as zero). */
export function bucketsFor(range: DateRange, granularity: Granularity): string[] {
  const out: string[] = [];
  for (const d of eachDate(range)) {
    const k = bucketKey(d, granularity);
    if (out[out.length - 1] !== k) out.push(k);
  }
  return out;
}

/** Share of a part in a whole, %, one decimal; null when the whole is not positive. */
export function sharePercent(part: number, whole: number): number | null {
  if (whole <= 0) return null;
  return divRound(part * 1000, whole) / 10;
}

// ---------------------------------------------------------------------------
// Insights
// ---------------------------------------------------------------------------

export const INSIGHT_RULES = {
  /** Sales change vs the previous period that is worth mentioning (%). */
  salesChangePercent: 10,
  /** One product's share of item sales that counts as concentration (%). */
  topProductSharePercent: 30,
  /** Minimum completed orders before product share is meaningful. */
  topProductMinOrders: 5,
  /** One channel's share of completed orders worth mentioning (%). */
  channelSharePercent: 60,
  channelMinOrders: 10,
  /** Unpaid balances older than this many days. */
  outstandingDays: 7,
} as const;

export type InsightKey =
  | "sales_up"
  | "sales_down"
  | "old_outstanding"
  | "missing_costs"
  | "products_without_cost"
  | "low_stock"
  | "top_product"
  | "channel_mix"
  | "inactive_repeat";

export type InsightTone = "positive" | "negative" | "warning" | "info";

export type InsightValue =
  | { type: "money"; minor: number }
  | { type: "percent"; value: number }
  | { type: "count"; value: number }
  | { type: "text"; value: string }
  | { type: "list"; items: string[] }
  | { type: "channel"; value: string };

export interface Insight {
  key: InsightKey;
  tone: InsightTone;
  /** The figures the sentence cites (message placeholders). */
  values: Record<string, InsightValue>;
  href?: string;
}

export interface InsightInput {
  /** Net sales (minor units) this period and the previous equivalent period. */
  sales?: { currentMinor: number; previousMinor: number };
  /** Best-selling product by item sales in the period, and all item sales. */
  topProduct?: { name: string; revenueMinor: number; totalRevenueMinor: number; completedOrders: number };
  /** Completed orders in the period whose cost of goods is incomplete; active products with no cost. */
  missingCosts?: { estimatedOrders: number; completedOrders: number; productsWithoutCost: number };
  /** Unpaid balances on orders older than INSIGHT_RULES.outstandingDays. */
  oldOutstanding?: { count: number; amountMinor: number };
  lowStock?: { count: number; names: string[] };
  /** Busiest sales channel among completed orders in the period. */
  channelMix?: { channel: string; orders: number; totalOrders: number };
  /** Customers with 2+ completed orders and none in the last `days` days. */
  inactiveRepeat?: { count: number; days: number };
}

/** Deterministic insights, most important first. Each rule fires only when its condition holds. */
export function buildInsights(input: InsightInput, limit = 6): Insight[] {
  const out: Insight[] = [];
  const r = INSIGHT_RULES;

  if (input.sales && input.sales.previousMinor > 0) {
    const change = percentChange(input.sales.currentMinor, input.sales.previousMinor);
    if (change !== null && Math.abs(change) >= r.salesChangePercent) {
      out.push({
        key: change > 0 ? "sales_up" : "sales_down",
        tone: change > 0 ? "positive" : "negative",
        values: {
          change: { type: "percent", value: Math.abs(change) },
          current: { type: "money", minor: input.sales.currentMinor },
          previous: { type: "money", minor: input.sales.previousMinor },
        },
      });
    }
  }

  if (input.oldOutstanding && input.oldOutstanding.count > 0 && input.oldOutstanding.amountMinor > 0) {
    out.push({
      key: "old_outstanding",
      tone: "warning",
      values: {
        count: { type: "count", value: input.oldOutstanding.count },
        amount: { type: "money", minor: input.oldOutstanding.amountMinor },
        days: { type: "count", value: r.outstandingDays },
      },
      href: "/app/orders?attention=unpaid",
    });
  }

  if (input.missingCosts) {
    const m = input.missingCosts;
    if (m.estimatedOrders > 0) {
      out.push({
        key: "missing_costs",
        tone: "warning",
        values: { count: { type: "count", value: m.estimatedOrders }, total: { type: "count", value: m.completedOrders } },
        href: "/app/products",
      });
    } else if (m.productsWithoutCost > 0) {
      out.push({
        key: "products_without_cost",
        tone: "info",
        values: { count: { type: "count", value: m.productsWithoutCost } },
        href: "/app/products",
      });
    }
  }

  if (input.lowStock && input.lowStock.count > 0) {
    out.push({
      key: "low_stock",
      tone: "warning",
      values: { count: { type: "count", value: input.lowStock.count }, names: { type: "list", items: input.lowStock.names.slice(0, 3) } },
      href: "/app/inventory",
    });
  }

  if (input.topProduct && input.topProduct.completedOrders >= r.topProductMinOrders) {
    const share = sharePercent(input.topProduct.revenueMinor, input.topProduct.totalRevenueMinor);
    if (share !== null && share >= r.topProductSharePercent) {
      out.push({
        key: "top_product",
        tone: "info",
        values: {
          name: { type: "text", value: input.topProduct.name },
          share: { type: "percent", value: share },
          revenue: { type: "money", minor: input.topProduct.revenueMinor },
        },
      });
    }
  }

  if (input.channelMix && input.channelMix.totalOrders >= r.channelMinOrders) {
    const share = sharePercent(input.channelMix.orders, input.channelMix.totalOrders);
    if (share !== null && share >= r.channelSharePercent) {
      out.push({
        key: "channel_mix",
        tone: "info",
        values: {
          channel: { type: "channel", value: input.channelMix.channel },
          share: { type: "percent", value: share },
          count: { type: "count", value: input.channelMix.orders },
          total: { type: "count", value: input.channelMix.totalOrders },
        },
      });
    }
  }

  if (input.inactiveRepeat && input.inactiveRepeat.count > 0) {
    out.push({
      key: "inactive_repeat",
      tone: "info",
      values: { count: { type: "count", value: input.inactiveRepeat.count }, days: { type: "count", value: input.inactiveRepeat.days } },
      href: "/app/customers",
    });
  }

  return out.slice(0, limit);
}
