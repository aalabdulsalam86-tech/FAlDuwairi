import { FinanceError, priceForMargin, priceForMarkup, unitEconomics, type UnitEconomics } from "@/lib/finance";
import { minorFactor, normalizeDigits } from "@/lib/money";

/**
 * Price calculator maths for the product page. Pure and integer-only: percentages are basis points,
 * money is minor units, and the price formulas come from src/lib/finance.
 */

/** Largest markup we accept (10,000%), which keeps cost × basis points inside safe integers. */
export const MAX_MARKUP_BP = 1_000_000;

/** "35", "35.5", "٣٥٫٥" → basis points (3500, 3550). Null for empty or invalid input. At most 2 decimals. */
export function parsePercentToBasisPoints(input: string): number | null {
  const s = normalizeDigits(input).trim().replace(/[%٪]/g, "");
  const m = /^(\d{1,6})(?:\.(\d{0,2}))?$/.exec(s);
  if (!m) return null;
  const whole = Number.parseInt(m[1] ?? "0", 10);
  const frac = Number.parseInt(((m[2] ?? "") + "00").slice(0, 2), 10);
  return whole * 100 + frac;
}

/** Rounding steps offered for KWD-style prices, in major units × 1000 (0.250, 0.500, 1.000). */
export const ROUNDING_STEPS_MILLI = [250, 500, 1000] as const;

/** A rounding step expressed in the currency's minor units (0.250 KD = 250 fils; 0.50 SAR = 50 halalas). */
export function stepMinor(stepMilli: number, currency: string): number {
  const factor = minorFactor(currency);
  // stepMilli is thousandths of a major unit; convert without floats.
  const scaled = stepMilli * factor;
  if (scaled % 1000 !== 0) return 1;
  return Math.max(1, scaled / 1000);
}

/** Rounds a price up to the next multiple of `step` (so a target margin or markup is still met). */
export function roundUpToStep(minor: number, step: number): number {
  if (!Number.isSafeInteger(minor) || minor < 0) throw new RangeError("price must be a non-negative integer");
  if (!Number.isSafeInteger(step) || step <= 1) return minor;
  const rest = minor % step;
  return rest === 0 ? minor : minor - rest + step;
}

export type TargetMode = "margin" | "markup";

export interface SuggestInput {
  /** Product cost per unit (null = unknown). */
  unitCostMinor: number | null;
  /** Packaging per unit (null = none recorded). */
  packagingMinor: number | null;
  mode: TargetMode;
  /** Target percentage as typed by the user. */
  percent: string;
  /** Rounding step in minor units; 0 or 1 = no extra rounding. */
  roundingStepMinor: number;
}

export type SuggestResult =
  | { ok: true; totalCostMinor: number; priceMinor: number; unroundedMinor: number; economics: UnitEconomics; profitMinor: number }
  | { ok: false; reason: "noCost" | "invalidPercent" | "marginTooHigh" | "markupTooHigh" };

/** Cost used by the calculator: unit cost plus packaging. Unknown unit cost stays unknown. */
export function totalUnitCost(unitCostMinor: number | null, packagingMinor: number | null): number | null {
  if (unitCostMinor === null) return null;
  return unitCostMinor + (packagingMinor ?? 0);
}

/**
 * Suggested selling price for a target margin (profit ÷ price) or markup (profit ÷ cost).
 * Uses priceForMargin / priceForMarkup, which round up to the currency's minor unit; an optional step
 * rounds further up (e.g. to the next 0.250 KD).
 */
export function suggestPrice(input: SuggestInput): SuggestResult {
  const cost = totalUnitCost(input.unitCostMinor, input.packagingMinor);
  if (cost === null) return { ok: false, reason: "noCost" };
  const bp = parsePercentToBasisPoints(input.percent);
  if (bp === null) return { ok: false, reason: "invalidPercent" };
  let unrounded: number;
  if (input.mode === "margin") {
    if (bp >= 10_000) return { ok: false, reason: "marginTooHigh" };
    try {
      unrounded = priceForMargin({ unitCostMinor: cost, marginBasisPoints: bp });
    } catch (e) {
      if (e instanceof FinanceError) return { ok: false, reason: "marginTooHigh" };
      throw e;
    }
  } else {
    if (bp > MAX_MARKUP_BP) return { ok: false, reason: "markupTooHigh" };
    // priceForMarkup rounds half away from zero; round up instead so the markup is never below target.
    const exact = priceForMarkup(cost, bp);
    unrounded = BigInt(exact) * 10_000n < BigInt(cost) * BigInt(10_000 + bp) ? exact + 1 : exact;
  }
  const price = roundUpToStep(unrounded, input.roundingStepMinor);
  return {
    ok: true,
    totalCostMinor: cost,
    priceMinor: price,
    unroundedMinor: unrounded,
    economics: unitEconomics(price, cost),
    profitMinor: price - cost,
  };
}
