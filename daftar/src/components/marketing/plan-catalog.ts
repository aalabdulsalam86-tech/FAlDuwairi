import { z } from "zod";
import { FEATURES, PLAN_IDS, type Feature, type PlanId, type PlanLimits } from "@/lib/entitlements";

/** A plan as shown on the public pricing pages. Prices are integer minor units (fils). */
export interface PublicPlan {
  id: PlanId;
  nameAr: string;
  nameEn: string;
  priceMonthlyMinor: number;
  priceYearlyMinor: number;
  currency: string;
  /** null = unlimited (fair use). */
  limits: PlanLimits;
  features: Feature[];
}

/**
 * Static copy of the plans seeded by supabase/migrations/20261215000002_security_and_seed.sql
 * (plus features appended by later migrations, e.g. 20261216000900_storefront_feature.sql).
 * Used only when the database can't be reached; tests/unit/landing.test.ts keeps it equal to the seed.
 */
export const STATIC_PLANS: readonly PublicPlan[] = [
  {
    id: "free",
    nameAr: "مجاني",
    nameEn: "Free",
    priceMonthlyMinor: 0,
    priceYearlyMinor: 0,
    currency: "KWD",
    limits: { ordersPerMonth: 20, products: 25, users: 1, businesses: 1 },
    features: ["dashboard", "customers", "invoices", "whatsapp", "export"],
  },
  {
    id: "starter",
    nameAr: "المبتدئ",
    nameEn: "Starter",
    priceMonthlyMinor: 4990,
    priceYearlyMinor: 49900,
    currency: "KWD",
    limits: { ordersPerMonth: 200, products: 150, users: 1, businesses: 1 },
    features: ["dashboard", "customers", "invoices", "whatsapp", "export", "expenses", "profit", "payments", "calendar", "reports", "invoice_branding"],
  },
  {
    id: "business",
    nameAr: "الأعمال",
    nameEn: "Business",
    priceMonthlyMinor: 9990,
    priceYearlyMinor: 99900,
    currency: "KWD",
    limits: { ordersPerMonth: null, products: null, users: 3, businesses: 1 },
    features: [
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
      "recurring_expenses",
      "csv_import",
      "team",
      "priority_support",
      "storefront",
    ],
  },
  {
    id: "pro",
    nameAr: "الاحترافي",
    nameEn: "Pro",
    priceMonthlyMinor: 19990,
    priceYearlyMinor: 199900,
    currency: "KWD",
    limits: { ordersPerMonth: null, products: null, users: 10, businesses: 3 },
    features: [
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
      "recurring_expenses",
      "csv_import",
      "team",
      "priority_support",
      "custom_permissions",
      "multi_business",
      "extended_audit",
      "storefront",
    ],
  },
];

const limit = z.number().int().nonnegative().nullable();
const planRow = z.object({
  id: z.enum(PLAN_IDS),
  nameAr: z.string().min(1),
  nameEn: z.string().min(1),
  priceMonthlyMinor: z.number().int().nonnegative(),
  priceYearlyMinor: z.number().int().nonnegative(),
  currency: z.string().length(3),
  limits: z.object({ ordersPerMonth: limit, products: limit, users: limit, businesses: limit }),
  features: z.array(z.string()),
});

/** Validates rows read from app.plans (camelCase columns). Returns [] if any row is malformed. */
export function normalizePlanRows(rows: readonly unknown[]): PublicPlan[] {
  const plans: PublicPlan[] = [];
  for (const row of rows) {
    const parsed = planRow.safeParse(row);
    if (!parsed.success) return [];
    const p = parsed.data;
    plans.push({
      ...p,
      currency: p.currency.trim().toUpperCase(),
      features: p.features.filter((f): f is Feature => (FEATURES as readonly string[]).includes(f)),
    });
  }
  return plans;
}

export function planName(plan: PublicPlan, locale: string): string {
  return locale === "en" ? plan.nameEn : plan.nameAr;
}

/** Features a plan adds on top of the previous (cheaper) plan; the first plan lists everything. */
export function addedFeatures(plans: readonly PublicPlan[], index: number): Feature[] {
  const plan = plans[index];
  if (!plan) return [];
  const previous = index > 0 ? new Set(plans[index - 1]?.features ?? []) : new Set<Feature>();
  return plan.features.filter((f) => !previous.has(f));
}

/** Every feature offered by at least one plan, in the canonical FEATURES order. */
export function comparisonFeatures(plans: readonly PublicPlan[]): Feature[] {
  const offered = new Set(plans.flatMap((p) => p.features));
  return FEATURES.filter((f) => offered.has(f));
}
