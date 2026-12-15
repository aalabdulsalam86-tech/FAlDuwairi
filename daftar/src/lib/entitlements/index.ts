/**
 * Plan entitlements. The single place that decides what a business may do.
 * Server code calls these with the subscription loaded from the database; the UI only mirrors them.
 */

export const PLAN_IDS = ["free", "starter", "business", "pro"] as const;
export type PlanId = (typeof PLAN_IDS)[number];

export const FEATURES = [
  "dashboard",
  "customers",
  "invoices",
  "whatsapp",
  "export",
  "expenses",
  "profit",
  "payments",
  "calendar",
  "reports",
  "invoice_branding",
  "inventory",
  "advanced_reports",
  "segments",
  "invoice_themes",
  "storefront",
  "recurring_expenses",
  "csv_import",
  "team",
  "priority_support",
  "custom_permissions",
  "multi_business",
  "extended_audit",
] as const;
export type Feature = (typeof FEATURES)[number];

export interface PlanLimits {
  /** null = unlimited (fair use). */
  ordersPerMonth: number | null;
  products: number | null;
  users: number | null;
  businesses: number | null;
}

export type SubscriptionStatus = "trialing" | "active" | "past_due" | "canceled" | "expired";

export interface SubscriptionSnapshot {
  planId: string | null;
  status: SubscriptionStatus | null;
  trialEndsAt: Date | null;
  currentPeriodEnd: Date | null;
  graceUntil: Date | null;
  limits: Partial<PlanLimits> | null;
  features: string[] | null;
  isDemo: boolean;
}

export interface Entitlements {
  planId: PlanId;
  /** What the subscription row says, after time-based expiry is applied. */
  status: SubscriptionStatus | "none";
  isTrial: boolean;
  trialDaysLeft: number | null;
  inGracePeriod: boolean;
  limits: PlanLimits;
  features: ReadonlySet<Feature>;
}

export const FREE_LIMITS: PlanLimits = { ordersPerMonth: 20, products: 25, users: 1, businesses: 1 };
export const FREE_FEATURES: readonly Feature[] = ["dashboard", "customers", "invoices", "whatsapp", "export"];

const DAY_MS = 86_400_000;

function isPlanId(v: string | null): v is PlanId {
  return v !== null && (PLAN_IDS as readonly string[]).includes(v);
}

function normalizeLimits(limits: Partial<PlanLimits> | null): PlanLimits {
  const pick = (k: keyof PlanLimits) => {
    const v = limits?.[k];
    return v === undefined ? FREE_LIMITS[k] : v;
  };
  return { ordersPerMonth: pick("ordersPerMonth"), products: pick("products"), users: pick("users"), businesses: pick("businesses") };
}

/**
 * Resolves what a business is entitled to right now.
 * - trialing past trial end, or canceled/expired, or past_due beyond the grace period → Free.
 * - Demo businesses get every feature with no limits (they are isolated sample data).
 * Records are never deleted when a subscription lapses; only limits change.
 */
export function resolveEntitlements(sub: SubscriptionSnapshot | null, now: Date = new Date()): Entitlements {
  if (sub?.isDemo) {
    return {
      planId: "business",
      status: "active",
      isTrial: false,
      trialDaysLeft: null,
      inGracePeriod: false,
      limits: { ordersPerMonth: null, products: null, users: 1, businesses: null },
      features: new Set(FEATURES.filter((f) => f !== "multi_business" && f !== "custom_permissions")),
    };
  }
  const free: Entitlements = {
    planId: "free",
    status: sub?.status ?? "none",
    isTrial: false,
    trialDaysLeft: null,
    inGracePeriod: false,
    limits: FREE_LIMITS,
    features: new Set(FREE_FEATURES),
  };
  if (!sub || !isPlanId(sub.planId) || !sub.status) return free;

  const t = now.getTime();
  let effective = false;
  let inGracePeriod = false;
  let isTrial = false;
  let trialDaysLeft: number | null = null;
  switch (sub.status) {
    case "trialing":
      isTrial = true;
      effective = !sub.trialEndsAt || sub.trialEndsAt.getTime() > t;
      if (sub.trialEndsAt) trialDaysLeft = Math.max(0, Math.ceil((sub.trialEndsAt.getTime() - t) / DAY_MS));
      break;
    case "active":
      // A paid period that ended without renewal falls back unless a grace period covers it.
      effective =
        !sub.currentPeriodEnd ||
        sub.currentPeriodEnd.getTime() > t ||
        (sub.graceUntil !== null && sub.graceUntil.getTime() > t);
      inGracePeriod = effective && sub.currentPeriodEnd !== null && sub.currentPeriodEnd.getTime() <= t;
      break;
    case "past_due":
      effective = sub.graceUntil !== null && sub.graceUntil.getTime() > t;
      inGracePeriod = effective;
      break;
    default:
      effective = false;
  }
  if (!effective) return { ...free, status: isTrial ? "expired" : sub.status };
  const features = new Set<Feature>(
    (sub.features ?? []).filter((f): f is Feature => (FEATURES as readonly string[]).includes(f)),
  );
  return {
    planId: sub.planId,
    status: sub.status,
    isTrial,
    trialDaysLeft,
    inGracePeriod,
    limits: normalizeLimits(sub.limits),
    features,
  };
}

export function hasFeature(ent: Entitlements, feature: Feature): boolean {
  return ent.features.has(feature);
}

/** Whether one more unit fits under a limit (null = unlimited). */
export function withinLimit(limit: number | null, currentCount: number): boolean {
  return limit === null || currentCount < limit;
}

/** The cheapest plan that includes a feature, for upgrade prompts. */
export const FEATURE_MIN_PLAN: Record<Feature, PlanId> = {
  dashboard: "free",
  customers: "free",
  invoices: "free",
  whatsapp: "free",
  export: "free",
  expenses: "starter",
  profit: "starter",
  payments: "starter",
  calendar: "starter",
  reports: "starter",
  invoice_branding: "starter",
  inventory: "business",
  advanced_reports: "business",
  segments: "business",
  invoice_themes: "business",
  storefront: "business",
  recurring_expenses: "business",
  csv_import: "business",
  team: "business",
  priority_support: "business",
  custom_permissions: "pro",
  multi_business: "pro",
  extended_audit: "pro",
};

export const TRIAL_DAYS = 14;
export const TRIAL_PLAN: PlanId = "business";
export const GRACE_DAYS = 7;
