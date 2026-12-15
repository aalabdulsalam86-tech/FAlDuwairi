import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getProfile, getSessionUser, type Profile } from "./auth";
import { isUuid, withUser, type Tx } from "./db";
import { AppError } from "./errors";
import { resolveEntitlements, hasFeature, type Entitlements, type Feature, type SubscriptionStatus } from "@/lib/entitlements";

export const BUSINESS_COOKIE = "daftar_bid";

export type Permission =
  | "business.manage"
  | "business.delete"
  | "billing.manage"
  | "team.manage"
  | "data.export"
  | "orders.read"
  | "orders.read_assigned"
  | "orders.write"
  | "orders.status"
  | "customers.read"
  | "customers.write"
  | "products.read"
  | "products.write"
  | "products.costs"
  | "inventory.read"
  | "inventory.write"
  | "payments.read"
  | "payments.write"
  | "expenses.read"
  | "expenses.write"
  | "invoices.read"
  | "invoices.write"
  | "reports.financial"
  | "deliveries.read_assigned"
  | "deliveries.update";

export type Role = "owner" | "manager" | "sales" | "preparation" | "driver" | "accountant";

export interface BusinessSummary {
  id: string;
  name: string;
  slug: string;
  category: string;
  country: string;
  currency: string;
  timezone: string;
  locale: "ar" | "en";
  phone: string | null;
  instagram: string | null;
  address: string | null;
  logoPath: string | null;
  orderPrefix: string;
  isDemo: boolean;
  status: "active" | "suspended";
  ownerId: string;
  onboardingCompletedAt: Date | null;
  salesChannels: string[];
}

export interface BusinessContext {
  userId: string;
  profile: Profile;
  business: BusinessSummary;
  role: Role;
  permissions: ReadonlySet<Permission>;
  entitlements: Entitlements;
  memberships: { id: string; name: string; isDemo: boolean; role: Role }[];
}

interface MembershipRow {
  id: string;
  name: string;
  isDemo: boolean;
  role: Role;
}

async function loadContext(tx: Tx, userId: string, businessId: string, profile: Profile): Promise<Omit<BusinessContext, "memberships"> | null> {
  const [business] = await tx<BusinessSummary[]>`
    select id, name, slug, category, country, currency, timezone, locale, phone, instagram, address, logo_path,
           order_prefix, is_demo, status, owner_id, onboarding_completed_at, sales_channels
    from app.businesses where id = ${businessId} and deleted_at is null`;
  if (!business) return null;
  const [member] = await tx<{ role: Role; extraPermissions: string[]; revokedPermissions: string[] }[]>`
    select role, extra_permissions, revoked_permissions from app.business_members
    where business_id = ${businessId} and user_id = ${userId} and status = 'active'`;
  if (!member) return null;
  const rolePerms = await tx<{ permission: Permission }[]>`
    select permission from app.role_permissions where role = ${member.role}`;
  const permissions = new Set<Permission>(rolePerms.map((r) => r.permission));
  for (const p of member.revokedPermissions) permissions.delete(p as Permission);
  for (const p of member.extraPermissions) permissions.add(p as Permission);
  if (business.status === "suspended") {
    for (const p of [...permissions]) if (!p.endsWith(".read") && !p.endsWith(".read_assigned")) permissions.delete(p);
  }
  const [sub] = await tx<
    {
      planId: string | null;
      status: string | null;
      trialEndsAt: Date | null;
      currentPeriodEnd: Date | null;
      graceUntil: Date | null;
      limits: Record<string, number | null> | null;
      features: string[] | null;
      isDemo: boolean;
    }[]
  >`select plan_id, status, trial_ends_at, current_period_end, grace_until, limits, features, is_demo
    from app.business_subscription(${businessId})`;
  const entitlements = resolveEntitlements(
    sub
      ? {
          planId: sub.planId,
          status: sub.status as SubscriptionStatus | null,
          trialEndsAt: sub.trialEndsAt,
          currentPeriodEnd: sub.currentPeriodEnd,
          graceUntil: sub.graceUntil,
          limits: sub.limits,
          features: sub.features,
          isDemo: sub.isDemo,
        }
      : null,
  );
  return { userId, profile, business, role: member.role, permissions, entitlements };
}

/** Business context for this request, or null when the user has no business yet. */
export const getBusinessContext = cache(async (): Promise<BusinessContext | null> => {
  const user = await getSessionUser();
  if (!user) return null;
  const profile = await getProfile();
  if (!profile) return null;
  const cookieStore = await cookies();
  const requested = cookieStore.get(BUSINESS_COOKIE)?.value;
  return withUser(user.id, async (tx) => {
    const memberships = await tx<MembershipRow[]>`
      select b.id, b.name, b.is_demo, m.role
      from app.business_members m join app.businesses b on b.id = m.business_id
      where m.user_id = ${user.id} and m.status = 'active' and b.deleted_at is null
      order by b.is_demo, b.created_at`;
    if (memberships.length === 0) return null;
    const candidates = [requested, profile.lastBusinessId, memberships.find((m) => !m.isDemo)?.id, memberships[0]?.id];
    for (const id of candidates) {
      if (!isUuid(id) || !memberships.some((m) => m.id === id)) continue;
      const ctx = await loadContext(tx, user.id, id, profile);
      if (ctx) return { ...ctx, memberships };
    }
    return null;
  });
});

/** Page guard: signed in, has a business, (optionally) has a permission. */
export async function requireBusiness(permission?: Permission): Promise<BusinessContext> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const ctx = await getBusinessContext();
  if (!ctx) redirect("/onboarding");
  if (permission && !ctx.permissions.has(permission)) redirect("/app/dashboard?denied=1");
  return ctx;
}

/** Action guard: like requireBusiness but throws AppError (actions return error codes, not redirects). */
export async function assertBusiness(permission?: Permission): Promise<BusinessContext> {
  const user = await getSessionUser();
  if (!user) throw new AppError("unauthenticated");
  const ctx = await getBusinessContext();
  if (!ctx) throw new AppError("forbidden", "no business");
  if (permission && !ctx.permissions.has(permission)) {
    throw new AppError(ctx.business.status === "suspended" ? "read_only" : "forbidden", permission);
  }
  return ctx;
}

export function can(ctx: BusinessContext, permission: Permission): boolean {
  return ctx.permissions.has(permission);
}

export function assertFeature(ctx: BusinessContext, feature: Feature): void {
  if (!hasFeature(ctx.entitlements, feature)) throw new AppError("plan_feature", feature, { feature });
}

/** Runs fn as the current user (RLS) — the only way services touch tenant data. */
export function tenantTx<T>(ctx: BusinessContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return withUser(ctx.userId, fn);
}

/** Context for a known user and business without request cookies (scripts, tests, background jobs). */
export async function contextFor(userId: string, businessId: string): Promise<BusinessContext | null> {
  if (!isUuid(userId) || !isUuid(businessId)) return null;
  return withUser(userId, async (tx) => {
    const [profile] = await tx<Profile[]>`
      select id, email, full_name, locale, theme, is_platform_admin, last_business_id from app.profiles where id = ${userId}`;
    if (!profile) return null;
    const ctx = await loadContext(tx, userId, businessId, profile);
    if (!ctx) return null;
    const memberships = await tx<MembershipRow[]>`
      select b.id, b.name, b.is_demo, m.role
      from app.business_members m join app.businesses b on b.id = m.business_id
      where m.user_id = ${userId} and m.status = 'active' and b.deleted_at is null
      order by b.is_demo, b.created_at`;
    return { ...ctx, memberships };
  });
}
