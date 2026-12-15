import "server-only";
import { cache } from "react";
import { withSystem } from "@/server/db";
import { normalizePlanRows, STATIC_PLANS, type PublicPlan } from "./plan-catalog";

const TTL_MS = 5 * 60_000;
const FALLBACK_TTL_MS = 60_000;
const QUERY_TIMEOUT_MS = 2_000;

let memo: { until: number; plans: readonly PublicPlan[] } | null = null;

function timeout(ms: number): Promise<never> {
  return new Promise((_, reject) => setTimeout(() => reject(new Error("plans query timed out")), ms).unref?.());
}

/**
 * Public plans for the pricing pages, read from app.plans (reference data, no tenant rows, so the
 * system connection is fine for anonymous visitors). Falls back to the static copy of the same seed
 * when the database is unreachable, so the marketing site never breaks and never shows other numbers.
 */
export const getPublicPlans = cache(async (): Promise<readonly PublicPlan[]> => {
  const now = Date.now();
  if (memo && memo.until > now) return memo.plans;
  try {
    const rows = await Promise.race([
      withSystem(
        (tx) => tx`
          select id, name_ar, name_en, price_monthly_minor, price_yearly_minor, currency, limits, features
          from app.plans
          where is_public
          order by sort`,
      ),
      timeout(QUERY_TIMEOUT_MS),
    ]);
    const plans = normalizePlanRows(rows);
    if (plans.length > 0) {
      memo = { until: now + TTL_MS, plans };
      return plans;
    }
  } catch (error) {
    console.warn("[daftar] pricing: using the static plan list", error instanceof Error ? error.message : error);
  }
  memo = { until: now + FALLBACK_TTL_MS, plans: STATIC_PLANS };
  return STATIC_PLANS;
});
