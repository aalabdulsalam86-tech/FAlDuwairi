/**
 * Money is always an integer number of minor units (fils for KWD: 1 KD = 1000 fils).
 * Never multiply or divide a decimal amount by a power of ten with floats:
 * parse from strings with parseMoney() and format with formatMoney().
 * All values stay far below Number.MAX_SAFE_INTEGER (9e15 fils = 9 trillion KD).
 */

export type CurrencyCode = "KWD" | "SAR" | "AED" | "QAR" | "BHD" | "OMR";

export interface CurrencyInfo {
  code: CurrencyCode;
  decimals: number;
  symbolAr: string;
  symbolEn: string;
}

export const CURRENCIES: Record<CurrencyCode, CurrencyInfo> = {
  KWD: { code: "KWD", decimals: 3, symbolAr: "د.ك", symbolEn: "KD" },
  BHD: { code: "BHD", decimals: 3, symbolAr: "د.ب", symbolEn: "BD" },
  OMR: { code: "OMR", decimals: 3, symbolAr: "ر.ع", symbolEn: "OMR" },
  SAR: { code: "SAR", decimals: 2, symbolAr: "ر.س", symbolEn: "SAR" },
  AED: { code: "AED", decimals: 2, symbolAr: "د.إ", symbolEn: "AED" },
  QAR: { code: "QAR", decimals: 2, symbolAr: "ر.ق", symbolEn: "QAR" },
};

export function isCurrencyCode(value: string): value is CurrencyCode {
  return Object.prototype.hasOwnProperty.call(CURRENCIES, value);
}

export function currencyInfo(code: string): CurrencyInfo {
  return isCurrencyCode(code) ? CURRENCIES[code] : CURRENCIES.KWD;
}

/** Minor units in one major unit, as an integer (1000 for KWD). */
export function minorFactor(code: string): number {
  return 10 ** currencyInfo(code).decimals;
}

const ARABIC_INDIC = "٠١٢٣٤٥٦٧٨٩";
const PERSIAN = "۰۱۲۳۴۵۶۷۸۹";

/** Converts Arabic-Indic and Persian digits to ASCII digits. */
export function normalizeDigits(input: string): string {
  let out = "";
  for (const ch of input) {
    const a = ARABIC_INDIC.indexOf(ch);
    const p = PERSIAN.indexOf(ch);
    if (a >= 0) out += String(a);
    else if (p >= 0) out += String(p);
    else if (ch === "٫") out += ".";
    else if (ch === "٬" || ch === "،") out += ",";
    else out += ch;
  }
  return out;
}

/**
 * Parses a user-entered amount ("12.750", "١٢٫٧٥", "1,250.5") into minor units.
 * Returns null for empty or invalid input, or more decimals than the currency allows.
 */
export function parseMoney(input: string | number | null | undefined, code: string = "KWD"): number | null {
  if (input === null || input === undefined) return null;
  const decimals = currencyInfo(code).decimals;
  let s = typeof input === "number" ? numberToPlainString(input) : normalizeDigits(input);
  s = s.trim().replace(/\s+/g, "");
  if (s === "") return null;
  let negative = false;
  if (s.startsWith("-")) {
    negative = true;
    s = s.slice(1);
  }
  // Thousands separators: allow "1,250.500" but not "1,25".
  if (s.includes(",")) {
    if (!/^\d{1,3}(,\d{3})+(\.\d*)?$/.test(s)) return null;
    s = s.replace(/,/g, "");
  }
  const m = /^(\d*)(?:\.(\d*))?$/.exec(s);
  if (!m) return null;
  const whole = m[1] ?? "";
  const frac = m[2] ?? "";
  if (whole === "" && frac === "") return null;
  if (frac.length > decimals) {
    // Allow trailing zeros beyond precision ("12.7500" for KWD), reject real extra precision.
    if (!/^0*$/.test(frac.slice(decimals))) return null;
  }
  const fracPadded = (frac + "0".repeat(decimals)).slice(0, decimals);
  const digits = (whole.replace(/^0+(?=\d)/, "") || "0") + fracPadded;
  if (digits.length > 15) return null;
  const value = Number.parseInt(digits, 10);
  if (!Number.isSafeInteger(value)) return null;
  return negative ? -value : value;
}

function numberToPlainString(n: number): string {
  if (!Number.isFinite(n)) return "";
  // toFixed(6) avoids exponent notation for typical amounts; trailing zeros are accepted by the parser.
  return n.toFixed(6);
}

/** Plain decimal string with the currency's exact precision, e.g. 12750 -> "12.750". */
export function toDecimalString(minor: number, code: string = "KWD"): string {
  assertMinor(minor);
  const decimals = currencyInfo(code).decimals;
  const negative = minor < 0;
  const abs = String(Math.abs(minor)).padStart(decimals + 1, "0");
  const whole = abs.slice(0, abs.length - decimals);
  const frac = abs.slice(abs.length - decimals);
  return `${negative ? "-" : ""}${whole}${decimals > 0 ? "." + frac : ""}`;
}

export interface FormatOptions {
  locale?: "ar" | "en";
  /** Show the currency symbol (default true). */
  symbol?: boolean;
  /** Prefix positive numbers with + (for changes). */
  signed?: boolean;
}

/** Display string with grouping, e.g. "1,250.500 د.ك" (ar) or "KD 1,250.500" (en). Always Latin digits. */
export function formatMoney(minor: number, code: string = "KWD", opts: FormatOptions = {}): string {
  const { locale = "ar", symbol = true, signed = false } = opts;
  const info = currencyInfo(code);
  const plain = toDecimalString(minor, code);
  const negative = plain.startsWith("-");
  const [whole = "0", frac] = (negative ? plain.slice(1) : plain).split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const num = `${grouped}${frac !== undefined ? "." + frac : ""}`;
  const sign = negative ? "-" : signed && minor > 0 ? "+" : "";
  if (!symbol) return `${sign}${num}`;
  return locale === "ar" ? `${sign}${num} ${info.symbolAr}` : `${sign}${info.symbolEn} ${num}`;
}

export function assertMinor(value: number): void {
  if (!Number.isSafeInteger(value)) {
    throw new TypeError(`Money must be an integer number of minor units, got ${value}`);
  }
}

export function sumMinor(values: Iterable<number>): number {
  let total = 0;
  for (const v of values) {
    assertMinor(v);
    total += v;
  }
  assertMinor(total);
  return total;
}

/** quantity (integer) × unit price (minor units). */
export function multiplyMinor(unitMinor: number, quantity: number): number {
  assertMinor(unitMinor);
  if (!Number.isSafeInteger(quantity)) throw new TypeError("Quantity must be an integer");
  const result = unitMinor * quantity;
  assertMinor(result);
  return result;
}

/**
 * Integer division with round-half-away-from-zero. Used for percentages and allocations
 * so that no floating-point value ever becomes money.
 */
export function divRound(numerator: number, denominator: number): number {
  if (denominator === 0) throw new RangeError("Division by zero");
  const negative = numerator < 0 !== denominator < 0;
  const n = Math.abs(numerator);
  const d = Math.abs(denominator);
  const q = Math.floor(n / d);
  const r = n - q * d;
  const rounded = r * 2 >= d ? q + 1 : q;
  return negative ? -rounded : rounded;
}

/** amount × (basisPoints / 10000), rounded half away from zero. 250 bp = 2.5%. */
export function applyBasisPoints(minor: number, basisPoints: number): number {
  assertMinor(minor);
  if (!Number.isSafeInteger(basisPoints)) throw new TypeError("Basis points must be an integer");
  return divRound(minor * basisPoints, 10_000);
}
