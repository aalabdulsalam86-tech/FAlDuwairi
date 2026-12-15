import "server-only";
import { randomBytes } from "node:crypto";
import { AppError } from "@/server/errors";
import { pgCode, pgConstraint, withSystem, withUser } from "@/server/db";
import type { SessionUser } from "@/server/auth";
import { rateLimit } from "@/server/rate-limit";
import { audit } from "@/server/services/common";
import {
  hasFeature,
  resolveEntitlements,
  TRIAL_DAYS,
  TRIAL_PLAN,
  withinLimit,
  type SubscriptionStatus,
} from "@/lib/entitlements";
import { isValidSlug, onboardingSchema, slugify } from "@/lib/validation/onboarding";
import { parseInput } from "./account";
import { readLogo, storeLogo } from "./settings";

export interface OnboardingAccess {
  /** Real (non-demo) businesses this user owns. */
  ownedCount: number;
  /** May create one more business now (first business, or the plan includes several). */
  canCreate: boolean;
  /** Never had a subscription: finishing starts the free trial. */
  trialAvailable: boolean;
  /** Member of at least one business (own or someone else's), demo included. */
  hasMemberships: boolean;
  hasDemo: boolean;
  locale: "ar" | "en";
  fullName: string | null;
}

export async function getOnboardingAccess(user: SessionUser): Promise<OnboardingAccess> {
  return withUser(user.id, async (tx) => {
    const [profile] = await tx<{ locale: "ar" | "en"; fullName: string | null; deletedAt: Date | null }[]>`
      select locale, full_name, deleted_at from app.profiles where id = ${user.id}`;
    if (profile?.deletedAt) throw new AppError("unauthenticated");
    const [counts] = await tx<{ owned: number; memberships: number; demo: number }[]>`
      select
        (select count(*)::int from app.businesses where owner_id = ${user.id} and not is_demo and deleted_at is null) as owned,
        (select count(*)::int from app.business_members m join app.businesses b on b.id = m.business_id
          where m.user_id = ${user.id} and m.status = 'active' and b.deleted_at is null) as memberships,
        (select count(*)::int from app.businesses where owner_id = ${user.id} and is_demo and deleted_at is null) as demo`;
    const subs = await tx<
      {
        planId: string;
        status: SubscriptionStatus;
        trialEndsAt: Date | null;
        currentPeriodEnd: Date | null;
        graceUntil: Date | null;
        limits: Record<string, number | null> | null;
        features: string[] | null;
      }[]
    >`select s.plan_id, s.status, s.trial_ends_at, s.current_period_end, s.grace_until, p.limits, p.features
      from app.subscriptions s left join app.plans p on p.id = s.plan_id
      where s.owner_id = ${user.id} order by (s.status in ('trialing', 'active', 'past_due')) desc, s.created_at desc`;
    const current = subs.find((s) => s.status === "trialing" || s.status === "active" || s.status === "past_due") ?? null;
    const ent = resolveEntitlements(current ? { ...current, isDemo: false } : null);
    const owned = counts?.owned ?? 0;
    const canCreate = owned === 0 || (hasFeature(ent, "multi_business") && withinLimit(ent.limits.businesses, owned));
    return {
      ownedCount: owned,
      canCreate,
      trialAvailable: subs.length === 0,
      hasMemberships: (counts?.memberships ?? 0) > 0,
      hasDemo: (counts?.demo ?? 0) > 0,
      locale: profile?.locale ?? "ar",
      fullName: profile?.fullName ?? null,
    };
  });
}

/**
 * Whether a slug is free across all businesses (RLS would only show the user's own, so this reads as the system;
 * the slug is validated against the strict pattern first). Suggests a free alternative when taken.
 */
export async function checkSlug(user: SessionUser, raw: unknown): Promise<{ available: boolean; valid: boolean; suggestion: string | null }> {
  await rateLimit(`slug:${user.id}`, 120, 600);
  const slug = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (!isValidSlug(slug)) return { available: false, valid: false, suggestion: null };
  const base = slug.slice(0, 34).replace(/-+$/, "");
  const candidates = [slug, ...[2, 3, 4, 5].map((n) => `${base}-${n}`), `${base}-${randomBytes(2).toString("hex")}`].filter(isValidSlug);
  const taken = await withSystem(async (tx) => {
    const rows = await tx<{ slug: string }[]>`select slug from app.businesses where slug = any(${candidates})`;
    return new Set(rows.map((r) => r.slug));
  });
  if (!taken.has(slug)) return { available: true, valid: true, suggestion: null };
  return { available: false, valid: true, suggestion: candidates.find((c) => !taken.has(c)) ?? null };
}

/** First suggestion for a name: transliterated, or a neutral fallback. */
export function initialSlug(name: string): string {
  return slugify(name) || `shop-${randomBytes(3).toString("hex")}`;
}

/** Starts the free trial for an owner who never had a subscription. Idempotent and race-safe (advisory lock). */
async function startTrialIfNew(userId: string, businessId: string): Promise<boolean> {
  return withSystem(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtextextended(${`trial:${userId}`}, 0))`;
    const rows = await tx<{ id: string }[]>`
      insert into app.subscriptions (owner_id, plan_id, status, billing_interval, current_period_start, current_period_end, trial_ends_at)
      select ${userId}, ${TRIAL_PLAN}, 'trialing', 'month', now(), now() + make_interval(days => ${TRIAL_DAYS}), now() + make_interval(days => ${TRIAL_DAYS})
      where not exists (select 1 from app.subscriptions where owner_id = ${userId})
      returning id`;
    if (rows[0]) {
      await audit(tx, { userId, business: { id: businessId } }, "subscription.trial_started", "subscription", rows[0].id, {
        plan: TRIAL_PLAN,
        days: TRIAL_DAYS,
      });
    }
    return Boolean(rows[0]);
  });
}

export interface OnboardingResult {
  businessId: string;
  trialStarted: boolean;
  logoSaved: boolean;
}

/**
 * Creates the business from the wizard: app.create_business (as the user, RLS on), contact details, delivery zones
 * and slots, the optional first product, last_business_id; then the logo and, for a first-time owner, the trial.
 */
export async function completeOnboarding(user: SessionUser, raw: unknown, logoFile: unknown): Promise<OnboardingResult> {
  await rateLimit(`onboarding:${user.id}`, 10, 3600);
  const input = parseInput(onboardingSchema, raw);
  const logo = await readLogo(logoFile);
  const access = await getOnboardingAccess(user);
  if (!access.canCreate) throw new AppError("plan_feature", "multi_business", { feature: "multi_business" });

  let businessId: string;
  try {
    businessId = await withUser(user.id, async (tx) => {
      const [created] = await tx<{ id: string }[]>`
        select app.create_business(${input.name}, ${input.slug}, ${input.category}, ${input.country}, ${input.currency},
          ${input.timezone}, ${access.locale}, ${input.channels}, false) as id`;
      const id = created?.id;
      if (!id) throw new Error("business was not created");
      await tx`update app.businesses set phone = ${input.phone}, instagram = ${input.instagram}, order_prefix = ${input.orderPrefix},
        onboarding_completed_at = now() where id = ${id}`;
      await tx`update app.business_settings set delivery_slots = ${input.slots} where business_id = ${id}`;
      if (input.zones.length > 0) {
        await tx`insert into app.delivery_zones ${tx(input.zones.map((z) => ({ business_id: id, governorate: z.governorate, area: null, fee_minor: z.feeMinor })))}`;
      }
      if (input.product) {
        await tx`insert into app.products (business_id, name_ar, price_minor, cost_minor, created_at)
          values (${id}, ${input.product.name}, ${input.product.priceMinor}, ${input.product.costMinor}, now())`;
      }
      await tx`update app.profiles set last_business_id = ${id} where id = ${user.id}`;
      await audit(tx, { userId: user.id, business: { id } }, "business.created", "business", id, {
        category: input.category,
        country: input.country,
        zones: input.zones.length,
        firstProduct: Boolean(input.product),
      });
      return id;
    });
  } catch (error) {
    if (pgCode(error) === "23505" && pgConstraint(error) === "businesses_slug_key") {
      throw new AppError("validation", "slug", { fieldErrors: { slug: "slugTaken" } });
    }
    throw error;
  }

  let logoSaved = false;
  if (logo) {
    try {
      const path = await storeLogo(businessId, logo);
      await withUser(user.id, (tx) => tx`update app.businesses set logo_path = ${path} where id = ${businessId}`);
      logoSaved = true;
    } catch (error) {
      // The business exists; the logo can be added later in settings.
      console.error("[daftar] onboarding logo upload failed", error instanceof Error ? error.message : error);
    }
  }

  let trialStarted = false;
  try {
    trialStarted = await startTrialIfNew(user.id, businessId);
  } catch (error) {
    console.error("[daftar] trial creation failed", error instanceof Error ? error.message : error);
  }
  return { businessId, trialStarted, logoSaved };
}
