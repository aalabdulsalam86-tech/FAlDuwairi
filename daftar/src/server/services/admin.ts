import "server-only";
import { notFound, redirect } from "next/navigation";
import { addDays } from "date-fns";
import { z } from "zod";
import { getProfile, getSessionUser } from "@/server/auth";
import { isUuid, pgMessage, sql, withSystem, type Tx } from "@/server/db";
import { AppError } from "@/server/errors";
import { supabaseAdmin } from "@/server/supabase";
import { billingAvailability } from "@/server/billing";
import { lockCurrentSubscription, systemAudit } from "@/server/billing/apply";
import { monthlyEquivalentMinor } from "@/server/billing/logic";
import { fieldErrors } from "@/lib/validation/common";
import {
  announcementSchema,
  compPlanSchema,
  couponSchema,
  disableUserSchema,
  extendTrialSchema,
  kuwaitDayEnd,
  kuwaitDayStart,
  staffReplySchema,
  suspendBusinessSchema,
  ticketStatusSchema,
} from "@/lib/validation/admin";
import { likePattern, pageParams, toPage, type Page } from "./common";

/**
 * Platform administration (profiles.is_platform_admin = true, with a verified second factor: aal2).
 * Runs with withSystem, so every function here is reached only after requireAdmin()/assertAdmin().
 * Admins see platform metadata (accounts, plans, billing, support), never the contents of merchants'
 * customers, orders or payments. Every change is written to app.audit_logs with the admin's id.
 */

export interface AdminUser {
  userId: string;
  email: string;
}

/** Page guard. Not an admin → 404 (the area is not advertised). No 2FA this session → /admin/verify. */
export async function requireAdmin(): Promise<AdminUser> {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=/admin");
  const profile = await getProfile();
  if (!profile?.isPlatformAdmin) notFound();
  if (user.aal !== "aal2") redirect("/admin/verify");
  return { userId: user.id, email: user.email };
}

/** Action guard: same checks, as error codes. */
export async function assertAdmin(): Promise<AdminUser> {
  const user = await getSessionUser();
  if (!user) throw new AppError("unauthenticated");
  const profile = await getProfile();
  if (!profile?.isPlatformAdmin) throw new AppError("forbidden", "not a platform admin");
  if (user.aal !== "aal2") throw new AppError("forbidden", "second factor required", { reason: "mfa_required" });
  return { userId: user.id, email: user.email };
}

function parse<S extends z.ZodType>(schema: S, raw: unknown): z.output<S> {
  const r = schema.safeParse(raw);
  if (!r.success) throw new AppError("validation", "invalid admin input", { fieldErrors: fieldErrors(r.error) });
  return r.data;
}

function adminAudit(tx: Tx, admin: AdminUser, action: string, entityType: string, entityId: string | null, data: Record<string, unknown>, businessId?: string | null) {
  return systemAudit(tx, action, entityType, entityId, data, { actorId: admin.userId, businessId: businessId ?? null });
}

const CURRENT = ["trialing", "active", "past_due"];

// ---------------------------------------------------------------------------
// Dashboard (aggregates only)
// ---------------------------------------------------------------------------

export interface DashboardMetrics {
  businessesTotal: number;
  businessesActive: number;
  businessesNewThisMonth: number;
  businessesSuspended: number;
  users: number;
  usersNewThisMonth: number;
  subscriptions: { planId: string; status: string; count: number }[];
  mrrMinor: number;
  payingAccounts: number;
  compedAccounts: number;
  trials: { started: number; active: number; ended: number; converted: number };
  webhookFailures: { last30: number; total: number };
  jobs: { failed: number; queued: number };
  revenueThisMonthMinor: number;
  openTickets: number;
}

export async function getDashboardMetrics(): Promise<DashboardMetrics> {
  return withSystem(async (tx) => {
    const monthStart = tx`(date_trunc('month', now() at time zone 'Asia/Kuwait') at time zone 'Asia/Kuwait')`;
    const [b] = await tx<{ total: number; active: number; newThisMonth: number; suspended: number }[]>`
      select count(*)::int as total,
             count(*) filter (where exists (
               select 1 from app.usage_counters u where u.business_id = b.id and u.metric = 'orders' and u.value > 0
                 and u.period >= to_char((now() at time zone 'Asia/Kuwait') - interval '1 month', 'YYYY-MM')))::int as active,
             count(*) filter (where b.created_at >= ${monthStart})::int as new_this_month,
             count(*) filter (where b.status = 'suspended')::int as suspended
      from app.businesses b where b.deleted_at is null and not b.is_demo`;
    const [u] = await tx<{ total: number; newThisMonth: number }[]>`
      select count(*)::int as total, count(*) filter (where created_at >= ${monthStart})::int as new_this_month
      from app.profiles where deleted_at is null`;
    const subscriptions = await tx<{ planId: string; status: string; count: number }[]>`
      select plan_id, status, count(*)::int as count from app.subscriptions group by plan_id, status order by plan_id, status`;
    const paying = await tx<{ billingInterval: "month" | "year"; priceMonthlyMinor: number; priceYearlyMinor: number; provider: string | null }[]>`
      select s.billing_interval, p.price_monthly_minor, p.price_yearly_minor, s.provider
      from app.subscriptions s join app.plans p on p.id = s.plan_id
      where s.status = 'active' and (s.current_period_end is null or s.current_period_end > now())`;
    const paid = paying.filter((s) => s.provider !== "comp");
    const mrrMinor = paid.reduce((sum, s) => sum + monthlyEquivalentMinor(s, s.billingInterval), 0);
    const [trials] = await tx<{ started: number; active: number; ended: number; converted: number }[]>`
      select count(*)::int as started,
             count(*) filter (where status = 'trialing' and trial_ends_at > now())::int as active,
             count(*) filter (where trial_ends_at <= now() or status <> 'trialing')::int as ended,
             count(*) filter (where exists (
               select 1 from app.subscription_invoices i where i.owner_id = s.owner_id and i.status = 'paid'
                 and i.provider is distinct from 'internal'))::int as converted
      from app.subscriptions s where trial_ends_at is not null`;
    const [w] = await tx<{ last30: number; total: number }[]>`
      select count(*) filter (where received_at > now() - interval '30 days')::int as last30, count(*)::int as total
      from app.webhook_events where status = 'failed'`;
    const [j] = await tx<{ failed: number; queued: number }[]>`
      select count(*) filter (where status = 'failed')::int as failed, count(*) filter (where status = 'queued')::int as queued
      from app.background_jobs`;
    const [r] = await tx<{ net: number }[]>`
      select coalesce(sum(case status when 'succeeded' then amount_minor when 'refunded' then -amount_minor else 0 end), 0)::bigint as net
      from app.billing_transactions where created_at >= ${monthStart}`;
    const [tk] = await tx<{ open: number }[]>`select count(*)::int as open from app.support_tickets where status = 'open'`;
    return {
      businessesTotal: b?.total ?? 0,
      businessesActive: b?.active ?? 0,
      businessesNewThisMonth: b?.newThisMonth ?? 0,
      businessesSuspended: b?.suspended ?? 0,
      users: u?.total ?? 0,
      usersNewThisMonth: u?.newThisMonth ?? 0,
      subscriptions,
      mrrMinor,
      payingAccounts: paid.length,
      compedAccounts: paying.length - paid.length,
      trials: trials ?? { started: 0, active: 0, ended: 0, converted: 0 },
      webhookFailures: w ?? { last30: 0, total: 0 },
      jobs: j ?? { failed: 0, queued: 0 },
      revenueThisMonthMinor: r?.net ?? 0,
      openTickets: tk?.open ?? 0,
    };
  });
}

// ---------------------------------------------------------------------------
// Businesses
// ---------------------------------------------------------------------------

export interface AdminBusinessRow {
  id: string;
  name: string;
  slug: string;
  status: "active" | "suspended";
  suspendedReason: string | null;
  isDemo: boolean;
  createdAt: Date;
  ownerId: string;
  ownerEmail: string;
  planId: string | null;
  subscriptionStatus: string | null;
  members: number;
}

export async function listBusinesses(f: { q?: string; status?: string; plan?: string; page?: unknown }): Promise<Page<AdminBusinessRow>> {
  const { page, limit, offset } = pageParams(f.page, 25);
  return withSystem(async (tx) => {
    const q = f.q?.trim();
    const conditions = [
      tx`b.deleted_at is null`,
      ...(q ? [tx`(b.name ilike ${likePattern(q)} or b.slug ilike ${likePattern(q)} or p.email ilike ${likePattern(q)})`] : []),
      ...(f.status === "active" || f.status === "suspended" ? [tx`b.status = ${f.status}`] : []),
      ...(f.status === "demo" ? [tx`b.is_demo`] : []),
      ...(f.plan === "free" ? [tx`s.id is null`] : f.plan && ["starter", "business", "pro"].includes(f.plan) ? [tx`s.plan_id = ${f.plan}`] : []),
    ];
    const where = conditions.reduce((acc, c, i) => (i === 0 ? tx`${c}` : tx`${acc} and ${c}`));
    const rows = await tx<(AdminBusinessRow & { total: number })[]>`
      select b.id, b.name, b.slug, b.status, b.suspended_reason, b.is_demo, b.created_at, b.owner_id, p.email as owner_email,
             s.plan_id, s.status as subscription_status,
             (select count(*)::int from app.business_members m where m.business_id = b.id and m.status = 'active') as members,
             count(*) over ()::int as total
      from app.businesses b
      join app.profiles p on p.id = b.owner_id
      left join app.subscriptions s on s.owner_id = b.owner_id and s.status = any(${CURRENT})
      where ${where}
      order by b.created_at desc
      limit ${limit} offset ${offset}`;
    return toPage(rows, rows[0]?.total ?? 0, page, limit);
  });
}

export async function setBusinessSuspended(admin: AdminUser, raw: unknown): Promise<void> {
  const input = parse(suspendBusinessSchema, raw);
  await withSystem(async (tx) => {
    const [b] = await tx<{ id: string; status: string; isDemo: boolean }[]>`
      select id, status, is_demo from app.businesses where id = ${input.businessId} and deleted_at is null for update`;
    if (!b) throw new AppError("not_found");
    const next = input.suspend ? "suspended" : "active";
    if (b.status === next) throw new AppError("invalid_state");
    await tx`update app.businesses set status = ${next}, suspended_reason = ${input.suspend ? input.reason : null} where id = ${b.id}`;
    await adminAudit(tx, admin, input.suspend ? "admin.business.suspend" : "admin.business.unsuspend", "business", b.id, { reason: input.reason }, b.id);
  });
}

// ---------------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------------

export interface AdminUserRow {
  id: string;
  email: string;
  fullName: string | null;
  isPlatformAdmin: boolean;
  createdAt: Date;
  businessesOwned: number;
  bannedUntil: Date | null;
  lastSignInAt: Date | null;
}

export async function listUsers(f: { q?: string; page?: unknown }): Promise<Page<AdminUserRow>> {
  const { page, limit, offset } = pageParams(f.page, 25);
  const rows = await withSystem(async (tx) => {
    const q = f.q?.trim();
    return tx<(Omit<AdminUserRow, "bannedUntil" | "lastSignInAt"> & { total: number })[]>`
      select p.id, p.email, p.full_name, p.is_platform_admin, p.created_at,
             (select count(*)::int from app.businesses b where b.owner_id = p.id and b.deleted_at is null and not b.is_demo) as businesses_owned,
             count(*) over ()::int as total
      from app.profiles p
      where p.deleted_at is null ${q ? tx`and (p.email ilike ${likePattern(q)} or p.full_name ilike ${likePattern(q)})` : tx``}
      order by p.created_at desc
      limit ${limit} offset ${offset}`;
  });
  // Sign-in state lives in Supabase Auth (same database, auth schema). Read-only; if not readable, show unknown.
  const auth = new Map<string, { bannedUntil: Date | null; lastSignInAt: Date | null }>();
  if (rows.length > 0) {
    try {
      const authRows = await withSystem((tx) => tx<{ id: string; bannedUntil: Date | null; lastSignInAt: Date | null }[]>`
        select id, banned_until, last_sign_in_at from auth.users where id = any(${rows.map((r) => r.id)}::uuid[])`);
      for (const a of authRows) auth.set(a.id, { bannedUntil: a.bannedUntil, lastSignInAt: a.lastSignInAt });
    } catch {
      // auth schema not readable with this role: leave unknown.
    }
  }
  return toPage(
    rows.map((r) => ({ ...r, bannedUntil: auth.get(r.id)?.bannedUntil ?? null, lastSignInAt: auth.get(r.id)?.lastSignInAt ?? null })),
    rows[0]?.total ?? 0,
    page,
    limit,
  );
}

/** Blocks or unblocks sign-in with Supabase Auth's ban_duration. Data is untouched. */
export async function setUserDisabled(admin: AdminUser, raw: unknown): Promise<void> {
  const input = parse(disableUserSchema, raw);
  if (input.userId === admin.userId) throw new AppError("invalid_state", "cannot disable yourself", { reason: "self" });
  const [target] = await withSystem((tx) => tx<{ id: string; isPlatformAdmin: boolean }[]>`
    select id, is_platform_admin from app.profiles where id = ${input.userId} and deleted_at is null`);
  if (!target) throw new AppError("not_found");
  if (target.isPlatformAdmin) throw new AppError("invalid_state", "cannot disable a platform admin", { reason: "admin_target" });
  let client;
  try {
    client = supabaseAdmin();
  } catch {
    throw new AppError("invalid_state", "service role key missing", { reason: "auth_admin_unavailable" });
  }
  const { error } = await client.auth.admin.updateUserById(input.userId, { ban_duration: input.disable ? "876000h" : "none" });
  if (error) throw new AppError("unknown", `auth admin update failed: ${error.status ?? ""}`);
  await withSystem((tx) =>
    adminAudit(tx, admin, input.disable ? "admin.user.disable" : "admin.user.enable", "user", input.userId, { reason: input.reason }),
  );
}

// ---------------------------------------------------------------------------
// Subscriptions
// ---------------------------------------------------------------------------

export interface AdminSubscriptionRow {
  id: string;
  ownerId: string;
  ownerEmail: string;
  planId: string;
  status: string;
  billingInterval: "month" | "year";
  currentPeriodEnd: Date | null;
  trialEndsAt: Date | null;
  graceUntil: Date | null;
  cancelAtPeriodEnd: boolean;
  scheduledPlanId: string | null;
  provider: string | null;
  createdAt: Date;
}

export async function listSubscriptions(f: { q?: string; status?: string; plan?: string; page?: unknown }): Promise<Page<AdminSubscriptionRow>> {
  const { page, limit, offset } = pageParams(f.page, 25);
  return withSystem(async (tx) => {
    const q = f.q?.trim();
    const conditions = [
      tx`true`,
      ...(q ? [tx`p.email ilike ${likePattern(q)}`] : []),
      ...(f.status && ["trialing", "active", "past_due", "canceled", "expired"].includes(f.status) ? [tx`s.status = ${f.status}`] : []),
      ...(f.plan && ["starter", "business", "pro"].includes(f.plan) ? [tx`s.plan_id = ${f.plan}`] : []),
    ];
    const where = conditions.reduce((acc, c, i) => (i === 0 ? tx`${c}` : tx`${acc} and ${c}`));
    const rows = await tx<(AdminSubscriptionRow & { total: number })[]>`
      select s.id, s.owner_id, p.email as owner_email, s.plan_id, s.status, s.billing_interval, s.current_period_end,
             s.trial_ends_at, s.grace_until, s.cancel_at_period_end, s.scheduled_plan_id, s.provider, s.created_at,
             count(*) over ()::int as total
      from app.subscriptions s join app.profiles p on p.id = s.owner_id
      where ${where}
      order by (s.status = any(${CURRENT})) desc, s.updated_at desc
      limit ${limit} offset ${offset}`;
    return toPage(rows, rows[0]?.total ?? 0, page, limit);
  });
}

/** Adds days to a trial (also re-opens a trial that expired, if the owner has no other current subscription). */
export async function extendTrial(admin: AdminUser, raw: unknown): Promise<void> {
  const input = parse(extendTrialSchema, raw);
  await withSystem(async (tx) => {
    const [s] = await tx<{ id: string; ownerId: string; status: string; trialEndsAt: Date | null }[]>`
      select id, owner_id, status, trial_ends_at from app.subscriptions where id = ${input.subscriptionId} for update`;
    if (!s || !s.trialEndsAt || !["trialing", "expired"].includes(s.status)) throw new AppError("invalid_state", "not a trial", { reason: "not_trial" });
    if (s.status === "expired") {
      const other = await lockCurrentSubscription(tx, s.ownerId);
      if (other) throw new AppError("invalid_state", "owner has a current subscription", { reason: "has_current" });
    }
    const base = s.trialEndsAt.getTime() > Date.now() ? s.trialEndsAt : new Date();
    const until = addDays(base, input.days);
    await tx`update app.subscriptions set status = 'trialing', trial_ends_at = ${until} where id = ${s.id}`;
    await adminAudit(tx, admin, "admin.subscription.extend_trial", "subscription", s.id, {
      ownerId: s.ownerId,
      days: input.days,
      trialEndsAt: until.toISOString(),
      reason: input.reason,
    });
  });
}

/** Gives an owner a paid plan for N days without payment. It ends by itself (cancel at period end). */
export async function compPlan(admin: AdminUser, raw: unknown): Promise<void> {
  const input = parse(compPlanSchema, raw);
  await withSystem(async (tx) => {
    const [owner] = await tx<{ id: string }[]>`select id from app.profiles where id = ${input.ownerId} and deleted_at is null`;
    if (!owner) throw new AppError("not_found");
    const now = new Date();
    const end = addDays(now, input.days);
    const current = await lockCurrentSubscription(tx, input.ownerId);
    let id: string;
    if (current) {
      id = current.id;
      await tx`update app.subscriptions set plan_id = ${input.planId}, status = 'active', billing_interval = 'month',
          current_period_start = ${now}, current_period_end = ${end}, grace_until = null, cancel_at_period_end = true,
          canceled_at = null, scheduled_plan_id = null, scheduled_interval = null, provider = 'comp'
        where id = ${current.id}`;
    } else {
      const [row] = await tx<{ id: string }[]>`
        insert into app.subscriptions (owner_id, plan_id, status, billing_interval, current_period_start, current_period_end,
          cancel_at_period_end, provider)
        values (${input.ownerId}, ${input.planId}, 'active', 'month', ${now}, ${end}, true, 'comp')
        returning id`;
      id = row!.id;
    }
    await adminAudit(tx, admin, "admin.subscription.comp", "subscription", id, {
      ownerId: input.ownerId,
      planId: input.planId,
      days: input.days,
      until: end.toISOString(),
      previous: current ? { planId: current.planId, status: current.status } : null,
      reason: input.reason,
    });
  });
}

// ---------------------------------------------------------------------------
// Revenue (Daftar's own billing transactions)
// ---------------------------------------------------------------------------

export interface RevenueMonth {
  month: string;
  succeededMinor: number;
  refundedMinor: number;
  netMinor: number;
  payments: number;
  failed: number;
}

export async function revenueByMonth(months = 12): Promise<RevenueMonth[]> {
  return withSystem((tx) => tx<RevenueMonth[]>`
    select to_char(created_at at time zone 'Asia/Kuwait', 'YYYY-MM') as month,
           coalesce(sum(amount_minor) filter (where status = 'succeeded'), 0)::bigint as succeeded_minor,
           coalesce(sum(amount_minor) filter (where status = 'refunded'), 0)::bigint as refunded_minor,
           (coalesce(sum(amount_minor) filter (where status = 'succeeded'), 0)
             - coalesce(sum(amount_minor) filter (where status = 'refunded'), 0))::bigint as net_minor,
           count(*) filter (where status = 'succeeded' and amount_minor > 0)::int as payments,
           count(*) filter (where status = 'failed')::int as failed
    from app.billing_transactions
    where created_at >= date_trunc('month', now() at time zone 'Asia/Kuwait') at time zone 'Asia/Kuwait' - make_interval(months => ${months - 1})
    group by 1
    order by 1 desc`);
}

// ---------------------------------------------------------------------------
// Support
// ---------------------------------------------------------------------------

export interface AdminTicketRow {
  id: string;
  subject: string;
  status: "open" | "pending" | "closed";
  priority: "normal" | "high";
  createdAt: Date;
  updatedAt: Date;
  userEmail: string;
  businessName: string | null;
  messages: number;
}

export async function listTickets(f: { status?: string; q?: string; page?: unknown }): Promise<Page<AdminTicketRow>> {
  const { page, limit, offset } = pageParams(f.page, 25);
  return withSystem(async (tx) => {
    const q = f.q?.trim();
    const status = f.status && ["open", "pending", "closed"].includes(f.status) ? f.status : null;
    const rows = await tx<(AdminTicketRow & { total: number })[]>`
      select t.id, t.subject, t.status, t.priority, t.created_at, t.updated_at, p.email as user_email, b.name as business_name,
             (select count(*)::int from app.support_messages m where m.ticket_id = t.id) as messages,
             count(*) over ()::int as total
      from app.support_tickets t
      join app.profiles p on p.id = t.user_id
      left join app.businesses b on b.id = t.business_id
      where ${status ? tx`t.status = ${status}` : tx`true`}
        ${q ? tx`and (t.subject ilike ${likePattern(q)} or p.email ilike ${likePattern(q)})` : tx``}
      order by case t.status when 'open' then 0 when 'pending' then 1 else 2 end, (t.priority = 'high') desc, t.updated_at desc
      limit ${limit} offset ${offset}`;
    return toPage(rows, rows[0]?.total ?? 0, page, limit);
  });
}

export interface AdminTicketDetail extends Omit<AdminTicketRow, "messages"> {
  businessId: string | null;
  thread: { id: string; body: string; isStaff: boolean; createdAt: Date; authorEmail: string }[];
}

export async function getTicket(id: string): Promise<AdminTicketDetail | null> {
  if (!isUuid(id)) return null;
  return withSystem(async (tx) => {
    const [t] = await tx<Omit<AdminTicketDetail, "thread">[]>`
      select t.id, t.subject, t.status, t.priority, t.created_at, t.updated_at, t.business_id, p.email as user_email, b.name as business_name
      from app.support_tickets t join app.profiles p on p.id = t.user_id left join app.businesses b on b.id = t.business_id
      where t.id = ${id}`;
    if (!t) return null;
    const thread = await tx<AdminTicketDetail["thread"]>`
      select m.id, m.body, m.is_staff, m.created_at, p.email as author_email
      from app.support_messages m join app.profiles p on p.id = m.author_id
      where m.ticket_id = ${id} order by m.created_at`;
    return { ...t, thread };
  });
}

export async function staffReply(admin: AdminUser, ticketId: string, raw: unknown): Promise<void> {
  if (!isUuid(ticketId)) throw new AppError("not_found");
  const input = parse(staffReplySchema, raw);
  await withSystem(async (tx) => {
    const [t] = await tx<{ id: string; businessId: string | null }[]>`select id, business_id from app.support_tickets where id = ${ticketId} for update`;
    if (!t) throw new AppError("not_found");
    await tx`insert into app.support_messages (ticket_id, author_id, is_staff, body) values (${ticketId}, ${admin.userId}, true, ${input.body})`;
    await tx`update app.support_tickets set status = ${input.status} where id = ${ticketId}`;
    await adminAudit(tx, admin, "admin.support.reply", "support_ticket", ticketId, { status: input.status }, t.businessId);
  });
}

export async function setTicketStatus(admin: AdminUser, ticketId: string, raw: unknown): Promise<void> {
  if (!isUuid(ticketId)) throw new AppError("not_found");
  const status = parse(ticketStatusSchema, raw);
  await withSystem(async (tx) => {
    const rows = await tx<{ businessId: string | null }[]>`update app.support_tickets set status = ${status} where id = ${ticketId} returning business_id`;
    if (rows.length === 0) throw new AppError("not_found");
    await adminAudit(tx, admin, "admin.support.status", "support_ticket", ticketId, { status }, rows[0]!.businessId);
  });
}

// ---------------------------------------------------------------------------
// Announcements
// ---------------------------------------------------------------------------

export interface AnnouncementRow {
  id: string;
  titleAr: string;
  titleEn: string;
  bodyAr: string;
  bodyEn: string;
  level: "info" | "warning" | "critical";
  startsAt: Date;
  endsAt: Date | null;
  isActive: boolean;
  createdAt: Date;
  createdByEmail: string | null;
}

export async function listAnnouncements(): Promise<AnnouncementRow[]> {
  return withSystem((tx) => tx<AnnouncementRow[]>`
    select a.id, a.title_ar, a.title_en, a.body_ar, a.body_en, a.level, a.starts_at, a.ends_at, a.is_active, a.created_at,
           p.email as created_by_email
    from app.announcements a left join app.profiles p on p.id = a.created_by
    order by a.created_at desc limit 100`);
}

export async function createAnnouncement(admin: AdminUser, raw: unknown): Promise<{ id: string }> {
  const input = parse(announcementSchema, raw);
  return withSystem(async (tx) => {
    const [row] = await tx<{ id: string }[]>`
      insert into app.announcements (title_ar, title_en, body_ar, body_en, level, starts_at, ends_at, is_active, created_by)
      values (${input.titleAr}, ${input.titleEn}, ${input.bodyAr}, ${input.bodyEn}, ${input.level},
        ${input.startsOn ? kuwaitDayStart(input.startsOn) : new Date()}, ${input.endsOn ? kuwaitDayEnd(input.endsOn) : null},
        ${input.publish}, ${admin.userId})
      returning id`;
    await adminAudit(tx, admin, "admin.announcement.create", "announcement", row!.id, { level: input.level, published: input.publish });
    return { id: row!.id };
  });
}

export async function setAnnouncementActive(admin: AdminUser, id: string, active: boolean): Promise<void> {
  if (!isUuid(id)) throw new AppError("not_found");
  await withSystem(async (tx) => {
    const rows = await tx`update app.announcements set is_active = ${active} where id = ${id} returning id`;
    if (rows.length === 0) throw new AppError("not_found");
    await adminAudit(tx, admin, active ? "admin.announcement.publish" : "admin.announcement.unpublish", "announcement", id, {});
  });
}

// ---------------------------------------------------------------------------
// Coupons
// ---------------------------------------------------------------------------

export interface AdminCouponRow {
  id: string;
  code: string;
  percentOff: number | null;
  amountOffMinor: number | null;
  duration: "once" | "repeating" | "forever";
  durationMonths: number | null;
  maxRedemptions: number | null;
  redeemedCount: number;
  validFrom: Date | null;
  validUntil: Date | null;
  appliesToPlans: string[];
  isActive: boolean;
  createdAt: Date;
  checkouts: number;
}

export async function listCoupons(): Promise<AdminCouponRow[]> {
  return withSystem((tx) => tx<AdminCouponRow[]>`
    select c.id, c.code, c.percent_off, c.amount_off_minor, c.duration, c.duration_months, c.max_redemptions, c.redeemed_count,
           c.valid_from, c.valid_until, c.applies_to_plans, c.is_active, c.created_at,
           (select count(*)::int from app.billing_checkouts k where k.coupon_id = c.id) as checkouts
    from app.coupons c order by c.created_at desc limit 200`);
}

export async function saveCoupon(admin: AdminUser, id: string | null, raw: unknown): Promise<{ id: string }> {
  if (id !== null && !isUuid(id)) throw new AppError("not_found");
  const v = parse(couponSchema, raw);
  const values = {
    code: v.code,
    percent_off: v.kind === "percent" ? v.percentOff : null,
    amount_off_minor: v.kind === "amount" ? v.amountOff : null,
    duration: v.duration,
    duration_months: v.duration === "repeating" ? v.durationMonths : null,
    max_redemptions: v.maxRedemptions,
    valid_from: v.validFrom ? kuwaitDayStart(v.validFrom) : null,
    valid_until: v.validUntil ? kuwaitDayEnd(v.validUntil) : null,
    applies_to_plans: v.plans,
    is_active: v.isActive,
  };
  return withSystem(async (tx) => {
    let couponId: string;
    if (id) {
      const rows = await tx<{ id: string }[]>`update app.coupons set ${tx(values)} where id = ${id} returning id`;
      if (rows.length === 0) throw new AppError("not_found");
      couponId = id;
    } else {
      const [row] = await tx<{ id: string }[]>`insert into app.coupons ${tx(values)} returning id`;
      couponId = row!.id;
    }
    await adminAudit(tx, admin, id ? "admin.coupon.update" : "admin.coupon.create", "coupon", couponId, {
      code: v.code,
      percentOff: values.percent_off,
      amountOffMinor: values.amount_off_minor,
      duration: v.duration,
      plans: v.plans,
      active: v.isActive,
    });
    return { id: couponId };
  });
}

export async function setCouponActive(admin: AdminUser, id: string, active: boolean): Promise<void> {
  if (!isUuid(id)) throw new AppError("not_found");
  await withSystem(async (tx) => {
    const rows = await tx<{ code: string }[]>`update app.coupons set is_active = ${active} where id = ${id} returning code`;
    if (rows.length === 0) throw new AppError("not_found");
    await adminAudit(tx, admin, active ? "admin.coupon.activate" : "admin.coupon.deactivate", "coupon", id, { code: rows[0]!.code });
  });
}

/** Only coupons that were never used can be deleted; used ones are deactivated instead (history stays intact). */
export async function deleteCoupon(admin: AdminUser, id: string): Promise<void> {
  if (!isUuid(id)) throw new AppError("not_found");
  await withSystem(async (tx) => {
    const [c] = await tx<{ code: string; used: boolean }[]>`
      select code, (redeemed_count > 0
        or exists (select 1 from app.coupon_redemptions r where r.coupon_id = c.id)
        or exists (select 1 from app.billing_checkouts k where k.coupon_id = c.id)
        or exists (select 1 from app.subscriptions s where s.coupon_id = c.id)) as used
      from app.coupons c where c.id = ${id} for update`;
    if (!c) throw new AppError("not_found");
    if (c.used) throw new AppError("invalid_state", "coupon was used", { reason: "coupon_used" });
    await tx`delete from app.coupons where id = ${id}`;
    await adminAudit(tx, admin, "admin.coupon.delete", "coupon", id, { code: c.code });
  });
}

// ---------------------------------------------------------------------------
// Audit logs
// ---------------------------------------------------------------------------

export interface AuditRow {
  id: number;
  createdAt: Date;
  action: string;
  entityType: string | null;
  entityId: string | null;
  businessId: string | null;
  businessName: string | null;
  actorEmail: string | null;
  data: Record<string, unknown> | null;
}

/**
 * Platform-level entries (admin.*, billing.*) show their data. Merchant entries show only who/what/when:
 * their data can describe customers or orders, which admins do not read.
 */
export async function listAuditLogs(f: { business?: string; action?: string; from?: string; to?: string; page?: unknown }): Promise<Page<AuditRow>> {
  const { page, limit, offset } = pageParams(f.page, 50);
  return withSystem(async (tx) => {
    const action = f.action?.trim().slice(0, 60);
    const conditions = [
      tx`true`,
      ...(f.business && isUuid(f.business) ? [tx`a.business_id = ${f.business}`] : []),
      ...(action ? [tx`a.action ilike ${likePattern(action)}`] : []),
      ...(f.from ? [tx`a.created_at >= ${kuwaitDayStart(f.from)}`] : []),
      ...(f.to ? [tx`a.created_at < ${kuwaitDayEnd(f.to)}`] : []),
    ];
    const where = conditions.reduce((acc, c, i) => (i === 0 ? tx`${c}` : tx`${acc} and ${c}`));
    const [{ count } = { count: 0 }] = await tx<{ count: number }[]>`select count(*)::int as count from app.audit_logs a where ${where}`;
    const rows = await tx<AuditRow[]>`
      select a.id, a.created_at, a.action, a.entity_type, a.entity_id, a.business_id, b.name as business_name, p.email as actor_email,
             case when a.action like 'admin.%' or a.action like 'billing.%' then a.data else null end as data
      from app.audit_logs a
      left join app.businesses b on b.id = a.business_id
      left join app.profiles p on p.id = a.actor_id
      where ${where}
      order by a.created_at desc, a.id desc
      limit ${limit} offset ${offset}`;
    return toPage(rows, count, page, limit);
  });
}

// ---------------------------------------------------------------------------
// System health
// ---------------------------------------------------------------------------

/** Names only, never values. */
const ENV_FLAGS = [
  "DATABASE_URL",
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "NEXT_PUBLIC_APP_URL",
  "CRON_SECRET",
  "BILLING_PROVIDER",
  "BILLING_WEBHOOK_SECRET",
  "MYFATOORAH_API_KEY",
  "TAP_SECRET_KEY",
  "EMAIL_PROVIDER",
  "RESEND_API_KEY",
  "SENTRY_DSN",
  "PDF_CHROMIUM_PATH",
] as const;

export interface SystemHealth {
  db: { ok: boolean; latencyMs: number | null };
  migrations: { count: number; latest: string | null } | null;
  jobs: { queued: number; due: number; failed: number; running: number; oldestDue: Date | null } | null;
  cronRuns: { job: string; startedAt: Date; finishedAt: Date | null; status: string; error: string | null }[];
  webhooks: { failed24h: number; lastReceivedAt: Date | null } | null;
  env: { name: string; present: boolean }[];
  billing: ReturnType<typeof billingAvailability>;
}

export async function systemHealth(): Promise<SystemHealth> {
  let db: SystemHealth["db"] = { ok: false, latencyMs: null };
  try {
    const started = performance.now();
    await sql()`select 1`;
    db = { ok: true, latencyMs: Math.round(performance.now() - started) };
  } catch (error) {
    console.error("[daftar] health check: database unreachable", pgMessage(error));
  }
  const safe = async <T>(fn: () => Promise<T>): Promise<T | null> => {
    if (!db.ok) return null;
    try {
      return await fn();
    } catch {
      return null;
    }
  };
  const migrations = await safe(async () => {
    const [m] = await sql()<{ count: number; latest: string | null }[]>`
      select count(*)::int as count, max(version) as latest from supabase_migrations.schema_migrations`;
    return m ?? null;
  });
  const jobs = await safe(async () => {
    const [j] = await sql()<NonNullable<SystemHealth["jobs"]>[]>`
      select count(*) filter (where status = 'queued')::int as queued,
             count(*) filter (where status in ('queued', 'failed') and run_at <= now() and attempts < max_attempts)::int as due,
             count(*) filter (where status = 'failed')::int as failed,
             count(*) filter (where status = 'running')::int as running,
             min(run_at) filter (where status = 'queued' and run_at <= now()) as oldest_due
      from app.background_jobs`;
    return j ?? null;
  });
  const cronRuns =
    (await safe(() => sql()<SystemHealth["cronRuns"]>`
      select distinct on (job) job, started_at, finished_at, status, error from app.cron_runs order by job, started_at desc`)) ?? [];
  const webhooks = await safe(async () => {
    const [w] = await sql()<NonNullable<SystemHealth["webhooks"]>[]>`
      select count(*) filter (where status = 'failed' and received_at > now() - interval '24 hours')::int as failed24h,
             max(received_at) as last_received_at
      from app.webhook_events`;
    return w ?? null;
  });
  return {
    db,
    migrations,
    jobs,
    cronRuns: [...cronRuns],
    webhooks,
    env: ENV_FLAGS.map((name) => ({ name, present: Boolean(process.env[name]) })),
    billing: billingAvailability(),
  };
}
