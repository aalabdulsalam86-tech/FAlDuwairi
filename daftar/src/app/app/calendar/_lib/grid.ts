import { addDays, addMonths, endOfMonth, endOfWeek, format, startOfMonth, startOfWeek } from "date-fns";
import { isIsoDate } from "@/lib/finance/period";

/**
 * Calendar maths on yyyy-MM-dd strings (dates in the business time zone; "today" comes from businessToday).
 * The business week starts on Sunday in Kuwait. Weekday numbers are 0 = Sunday … 6 = Saturday, the same
 * convention as business_settings.closed_weekdays and the orders service's capacity warnings.
 */

export const WEEK_STARTS_ON = 0 as const;
export type CalendarView = "month" | "week";

const ISO = "yyyy-MM-dd";

function parse(date: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
}

function iso(date: Date): string {
  return format(date, ISO);
}

/** 0 = Sunday … 6 = Saturday, independent of the server's time zone. */
export function weekdayOf(date: string): number {
  return new Date(`${date}T12:00:00Z`).getUTCDay();
}

/** A valid anchor date from the URL, else today. */
export function anchorDate(value: unknown, today: string): string {
  return typeof value === "string" && isIsoDate(value) ? value : today;
}

export interface MonthGrid {
  /** First and last day of the month itself. */
  monthStart: string;
  monthEnd: string;
  /** First and last day shown (whole weeks, Sunday to Saturday). */
  from: string;
  to: string;
  weeks: string[][];
}

export function monthGrid(anchor: string): MonthGrid {
  const a = parse(anchor);
  const ms = startOfMonth(a);
  const me = endOfMonth(a);
  const from = startOfWeek(ms, { weekStartsOn: WEEK_STARTS_ON });
  const to = endOfWeek(me, { weekStartsOn: WEEK_STARTS_ON });
  const weeks: string[][] = [];
  for (let d = from; d <= to; ) {
    const week: string[] = [];
    for (let i = 0; i < 7; i++) {
      week.push(iso(d));
      d = addDays(d, 1);
    }
    weeks.push(week);
  }
  return { monthStart: iso(ms), monthEnd: iso(me), from: iso(from), to: iso(to), weeks };
}

export function weekDays(anchor: string): string[] {
  const start = startOfWeek(parse(anchor), { weekStartsOn: WEEK_STARTS_ON });
  return Array.from({ length: 7 }, (_, i) => iso(addDays(start, i)));
}

/** The anchor one step back or forward: a month in month view (day clamped), a week in week view. */
export function shiftAnchor(anchor: string, view: CalendarView, step: -1 | 1): string {
  const a = parse(anchor);
  return iso(view === "month" ? addMonths(a, step) : addDays(a, 7 * step));
}

export function isSameMonth(date: string, anchor: string): boolean {
  return date.slice(0, 7) === anchor.slice(0, 7);
}
