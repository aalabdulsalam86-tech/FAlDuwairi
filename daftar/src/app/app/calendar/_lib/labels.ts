/** Calendar labels with Latin digits (dates are yyyy-MM-dd business-local days, formatted at noon UTC). */

function intlLocale(locale: string): string {
  return locale === "ar" ? "ar-KW-u-nu-latn" : "en-GB";
}

function noon(date: string): Date {
  return new Date(`${date}T12:00:00Z`);
}

export function monthLabel(date: string, locale: string): string {
  return new Intl.DateTimeFormat(intlLocale(locale), { month: "long", year: "numeric", timeZone: "UTC" }).format(noon(date));
}

export function weekdayLabel(date: string, locale: string, width: "short" | "narrow" | "long" = "short"): string {
  return new Intl.DateTimeFormat(intlLocale(locale), { weekday: width, timeZone: "UTC" }).format(noon(date));
}

export function dayNumber(date: string): number {
  return Number(date.slice(8, 10));
}
