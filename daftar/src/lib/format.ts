import { formatMoney } from "@/lib/money";

/** Dates are stored as yyyy-MM-dd (business local) or UTC instants; shown in the business time zone. */
export function formatDate(
  value: string | Date | null | undefined,
  locale: string,
  opts: { timeZone?: string; style?: "short" | "medium" | "long" | "weekday" } = {},
): string {
  if (!value) return "";
  const style = opts.style ?? "medium";
  const isDateOnly = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
  const date = isDateOnly ? new Date(`${value}T12:00:00Z`) : new Date(value);
  const options: Intl.DateTimeFormatOptions =
    style === "short"
      ? { day: "numeric", month: "short" }
      : style === "long"
        ? { day: "numeric", month: "long", year: "numeric", weekday: "long" }
        : style === "weekday"
          ? { weekday: "short", day: "numeric", month: "short" }
          : { day: "numeric", month: "short", year: "numeric" };
  return new Intl.DateTimeFormat(locale === "ar" ? "ar-KW-u-nu-latn" : "en-GB", {
    ...options,
    timeZone: isDateOnly ? "UTC" : (opts.timeZone ?? "Asia/Kuwait"),
  }).format(date);
}

export function formatDateTime(value: string | Date | null | undefined, locale: string, timeZone = "Asia/Kuwait"): string {
  if (!value) return "";
  return new Intl.DateTimeFormat(locale === "ar" ? "ar-KW-u-nu-latn" : "en-GB", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  }).format(new Date(value));
}

export function formatNumber(value: number, locale: string, maximumFractionDigits = 0): string {
  return new Intl.NumberFormat(locale === "ar" ? "ar-KW-u-nu-latn" : "en-US", { maximumFractionDigits }).format(value);
}

export function formatPercent(value: number | null, locale: string): string {
  if (value === null) return "—";
  return `${formatNumber(value, locale, 1)}%`;
}

export function money(minor: number | null | undefined, currency: string, locale: string, opts: { symbol?: boolean; signed?: boolean } = {}): string {
  if (minor === null || minor === undefined) return "—";
  return formatMoney(minor, currency, { locale: locale === "en" ? "en" : "ar", ...opts });
}
