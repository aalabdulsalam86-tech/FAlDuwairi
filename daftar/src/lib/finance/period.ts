import { addDays, addMonths, differenceInCalendarDays, endOfMonth, format, startOfMonth, subDays, subMonths } from "date-fns";
import { TZDate } from "@date-fns/tz";

export const PERIOD_PRESETS = ["today", "yesterday", "last7", "this_month", "last_month", "custom"] as const;
export type PeriodPreset = (typeof PERIOD_PRESETS)[number];

/** An inclusive range of calendar dates in the business time zone (yyyy-MM-dd). */
export interface DateRange {
  from: string;
  to: string;
}

export interface Period extends DateRange {
  preset: PeriodPreset;
  previous: DateRange;
}

const ISO = "yyyy-MM-dd";

export function todayInZone(timeZone: string, now: Date = new Date()): string {
  return format(new TZDate(now.getTime(), timeZone), ISO);
}

function parseIso(date: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
}

function iso(date: Date): string {
  return format(date, ISO);
}

export function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = parseIso(value);
  return iso(d) === value;
}

/**
 * Resolves a dashboard/report period and the previous equivalent period, for comparisons.
 * "This month" is compared with the same number of days at the start of last month.
 */
export function resolvePeriod(
  preset: PeriodPreset,
  timeZone: string,
  custom?: { from?: string; to?: string },
  now: Date = new Date(),
): Period {
  const today = parseIso(todayInZone(timeZone, now));
  let from: Date;
  let to: Date;
  let previous: DateRange;
  switch (preset) {
    case "yesterday":
      from = to = subDays(today, 1);
      break;
    case "last7":
      from = subDays(today, 6);
      to = today;
      break;
    case "this_month": {
      from = startOfMonth(today);
      to = today;
      const prevFrom = subMonths(from, 1);
      const days = differenceInCalendarDays(to, from);
      const prevTo = addDays(prevFrom, days);
      const prevEnd = endOfMonth(prevFrom);
      previous = { from: iso(prevFrom), to: iso(prevTo > prevEnd ? prevEnd : prevTo) };
      return { preset, from: iso(from), to: iso(to), previous };
    }
    case "last_month": {
      from = startOfMonth(subMonths(today, 1));
      to = endOfMonth(from);
      const prevFrom = startOfMonth(subMonths(from, 1));
      previous = { from: iso(prevFrom), to: iso(endOfMonth(prevFrom)) };
      return { preset, from: iso(from), to: iso(to), previous };
    }
    case "custom": {
      const f = custom?.from && isIsoDate(custom.from) ? parseIso(custom.from) : subDays(today, 29);
      const t = custom?.to && isIsoDate(custom.to) ? parseIso(custom.to) : today;
      from = f <= t ? f : t;
      to = f <= t ? t : f;
      break;
    }
    case "today":
    default:
      from = to = today;
  }
  const length = differenceInCalendarDays(to, from) + 1;
  previous = { from: iso(subDays(from, length)), to: iso(subDays(from, 1)) };
  return { preset, from: iso(from), to: iso(to), previous };
}

/** Each date in an inclusive range (for chart axes). Capped at 400 days. */
export function eachDate(range: DateRange): string[] {
  const out: string[] = [];
  let d = parseIso(range.from);
  const end = parseIso(range.to);
  while (d <= end && out.length < 400) {
    out.push(iso(d));
    d = addDays(d, 1);
  }
  return out;
}

export function monthKey(date: string): string {
  return date.slice(0, 7);
}

export function addMonthsIso(date: string, months: number): string {
  return iso(addMonths(parseIso(date), months));
}

export function addDaysIso(date: string, days: number): string {
  return iso(addDays(parseIso(date), days));
}
