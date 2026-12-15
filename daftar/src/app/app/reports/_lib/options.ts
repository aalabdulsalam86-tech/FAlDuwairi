import "server-only";
import { getLocale, getTranslations } from "next-intl/server";
import type { BusinessContext } from "@/server/context";
import { REPORTS, type ReportKey, type ReportLabels, type ReportOptions } from "@/server/services/reports";
import { periodFromParams, trendGranularity, type Granularity } from "@/lib/insights";

export const REPORT_GROUPS = ["day", "week", "month"] as const satisfies readonly Granularity[];

type Params = Record<string, string | string[] | undefined>;

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

function isGroup(value: unknown): value is Granularity {
  return typeof value === "string" && (REPORT_GROUPS as readonly string[]).includes(value);
}

/** Translated labels for a report document (reports namespace + shared status/channel/method names). */
export async function reportLabels(locale: "ar" | "en"): Promise<ReportLabels> {
  const t = await getTranslations({ locale, namespace: "reports" });
  const st = await getTranslations({ locale, namespace: "statuses" });
  const label = (group: "order" | "channel" | "method" | "refundReason" | "governorate", value: string) => {
    const key = `${group}.${value}`;
    return st.has(key as never) ? st(key as never) : value;
  };
  return {
    t: (key, values) => t(key as never, values as never),
    status: (s) => label("order", s),
    channel: (c) => label("channel", c),
    method: (m) => label("method", m),
    refundReason: (r) => label("refundReason", r),
    governorate: (g) => label("governorate", g),
  };
}

/**
 * Report options from the page or export URL: ?period=&from=&to= (business time zone) and ?group= for the
 * sales summary (default: daily up to about two months, weekly beyond).
 */
export async function reportOptions(ctx: BusinessContext, key: ReportKey, params: Params): Promise<ReportOptions> {
  const locale = (await getLocale()) === "en" ? "en" : "ar";
  const period = periodFromParams(params, ctx.business.timezone);
  const raw = one(params.group);
  const group: Granularity = REPORTS[key].grouping && isGroup(raw) ? raw : trendGranularity(period);
  return { period, group, locale, labels: await reportLabels(locale) };
}

/** The query string that reproduces the current report (for export and print links). */
export function reportQuery(params: Params, extra: Record<string, string> = {}): string {
  const sp = new URLSearchParams();
  for (const k of ["period", "from", "to", "group"]) {
    const v = one(params[k]);
    if (v) sp.set(k, v);
  }
  for (const [k, v] of Object.entries(extra)) sp.set(k, v);
  return sp.toString();
}
