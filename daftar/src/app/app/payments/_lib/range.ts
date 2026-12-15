import { isIsoDate, resolvePeriod, type PeriodPreset } from "@/lib/finance/period";

export const RANGE_PRESETS = ["all", "today", "last7", "this_month", "last_month", "custom"] as const;
export type RangePreset = (typeof RANGE_PRESETS)[number];

/**
 * Date filter from URL parameters: a preset (?period=) or a custom ?from=&to= range, in the business time zone.
 * `fallback` is the preset used when ?period= is missing.
 */
export function resolveRange(
  sp: { period?: string; from?: string; to?: string },
  timeZone: string,
  fallback: RangePreset,
): { preset: RangePreset; from?: string; to?: string } {
  const preset = (RANGE_PRESETS as readonly string[]).includes(sp.period ?? "") ? (sp.period as RangePreset) : fallback;
  if (preset === "all") return { preset };
  if (preset === "custom") {
    const from = sp.from && isIsoDate(sp.from) ? sp.from : undefined;
    const to = sp.to && isIsoDate(sp.to) ? sp.to : undefined;
    if (from && to && from > to) return { preset, from: to, to: from };
    return { preset, from, to };
  }
  const p = resolvePeriod(preset as PeriodPreset, timeZone);
  return { preset, from: p.from, to: p.to };
}
