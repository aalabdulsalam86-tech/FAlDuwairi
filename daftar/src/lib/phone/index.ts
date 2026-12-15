import { parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js/min";
import { normalizeDigits } from "@/lib/money";

/**
 * Normalises a phone number to E.164 (+96512345678). Local Kuwaiti numbers (8 digits) get +965.
 * Returns null when the number cannot be valid.
 */
export function normalizePhone(input: string | null | undefined, defaultCountry: string = "KW"): string | null {
  if (!input) return null;
  let s = normalizeDigits(input).replace(/[\s\-().]/g, "");
  if (s.startsWith("00")) s = "+" + s.slice(2);
  if (!s) return null;
  if (/^3000\d{4}$/.test(s) && defaultCountry === "KW") s = "+965" + s;
  if (isDemoPhone(s)) return s;
  const parsed = parsePhoneNumberFromString(s, defaultCountry as CountryCode);
  if (!parsed || !parsed.isValid()) return null;
  return parsed.number;
}

/** Display format: +965 1234 5678 style (international). */
export function formatPhone(e164: string | null | undefined): string {
  if (!e164) return "";
  if (isDemoPhone(e164)) return `+965 ${e164.slice(4, 8)} ${e164.slice(8)}`;
  const parsed = parsePhoneNumberFromString(e164);
  return parsed ? parsed.formatInternational() : e164;
}

/** Digits only, as wa.me expects. */
export function waNumber(e164: string): string {
  return e164.replace(/\D/g, "");
}

/**
 * Fictional numbers used by demo data: +965 3000 xxxx. Kuwaiti numbers starting with 3 are not an allocated
 * range (libphonenumber rejects them), so these can never reach a real person. WhatsApp links skip them.
 */
export function isDemoPhone(e164: string): boolean {
  return /^\+9653000\d{4}$/.test(e164);
}
