import "server-only";
import { z } from "zod";
import { TZDate } from "@date-fns/tz";
import { format } from "date-fns";
import { createTranslator } from "next-intl";
import arMessages from "@messages/ar/notifications.json";
import enMessages from "@messages/en/notifications.json";
import { isUuid, withSystem, type Tx } from "@/server/db";
import { AppError } from "@/server/errors";
import { can, tenantTx, type BusinessContext, type Permission } from "@/server/context";
import { env } from "@/server/env";
import { escapeHtml, sendEmail } from "@/server/email";
import { OPEN_ORDER_STATUSES } from "@/lib/finance";
import { addDaysIso, todayInZone } from "@/lib/finance/period";
import { formatMoney } from "@/lib/money";
import { formatDate } from "@/lib/format";
import { daysBetween, weekStart } from "@/lib/insights";
import { pageParams, toPage, type Page } from "./common";

/**
 * In-app notifications (and optional email copies).
 *
 * Generation is idempotent: every notification has a dedupe_key that is unique per business, so running the
 * generator again (cron, or a dashboard visit) never creates duplicates. Notifications are addressed to each
 * member who may act on them (by permission), so preferences are per user and amounts never reach staff who
 * cannot see money. In-app notifications are created any time; email copies respect the business's quiet hours.
 */

export const NOTIFICATION_TYPES = ["due_tomorrow", "overdue", "unpaid", "low_stock", "subscription"] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];
export const NOTIFICATION_CHANNELS = ["in_app", "email"] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

/** Who may receive each type: any one of these permissions ("owner" = the business owner only). */
const AUDIENCE: Record<NotificationType, Permission[] | "owner"> = {
  due_tomorrow: ["orders.read", "orders.read_assigned", "deliveries.read_assigned"],
  overdue: ["orders.read"],
  unpaid: ["payments.read"],
  low_stock: ["inventory.read"],
  subscription: "owner",
};

/** Unpaid completed orders are reported once, when the balance is older than this… */
export const UNPAID_AFTER_DAYS = 3;
/** …and only for orders completed in the last 30 days (no flood of old history on the first run). */
const UNPAID_LOOKBACK_DAYS = 30;
const SUBSCRIPTION_NOTICE_DAYS = 3;
const DAY_MS = 86_400_000;

// ---------------------------------------------------------------------------
// Pure helpers (exported for tests)
// ---------------------------------------------------------------------------

/** Only same-site paths are followed from a notification ("/app/..."), never external or protocol-relative URLs. */
export function safeLink(link: string | null | undefined): string | null {
  if (!link || !/^\/(?!\/)[\w\-./?=&%]*$/.test(link)) return null;
  return link;
}

function minutes(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

/** Whether a local time ("HH:mm") falls inside quiet hours; the window may wrap past midnight. */
export function inQuietHours(localTime: string, start: string | null, end: string | null): boolean {
  if (!start || !end) return false;
  const t = minutes(localTime);
  const s = minutes(start);
  const e = minutes(end);
  if (s === e) return false;
  return s < e ? t >= s && t < e : t >= s || t < e;
}

export function effectivePermissions(
  rolePermissions: readonly string[],
  extra: readonly string[],
  revoked: readonly string[],
  suspended: boolean,
): Set<string> {
  const set = new Set(rolePermissions);
  for (const p of revoked) set.delete(p);
  for (const p of extra) set.add(p);
  if (suspended) for (const p of [...set]) if (!p.endsWith(".read") && !p.endsWith(".read_assigned")) set.delete(p);
  return set;
}

type Values = Record<string, string | number>;
type Translate = (key: string, values?: Values) => string;

const translators: Record<"ar" | "en", Translate> = {
  ar: createTranslator({ locale: "ar", messages: { notifications: arMessages }, namespace: "notifications" }) as unknown as Translate,
  en: createTranslator({ locale: "en", messages: { notifications: enMessages }, namespace: "notifications" }) as unknown as Translate,
};

/** Renders a template in both languages (stored on the row, so the list does not depend on later edits). */
export function renderTemplate(template: string, values: { ar: Values; en: Values }) {
  const ar = translators.ar;
  const en = translators.en;
  return {
    title_ar: ar(`templates.${template}.title`, values.ar),
    title_en: en(`templates.${template}.title`, values.en),
    body_ar: ar(`templates.${template}.body`, values.ar),
    body_en: en(`templates.${template}.body`, values.en),
  };
}

// ---------------------------------------------------------------------------
// Generation
// ---------------------------------------------------------------------------

interface Member {
  userId: string;
  role: string;
  permissions: Set<string>;
}

interface NotificationInsert {
  business_id: string;
  user_id: string;
  type: NotificationType;
  title_ar: string;
  title_en: string;
  body_ar: string;
  body_en: string;
  link: string;
  dedupe_key: string;
}

async function loadMembers(tx: Tx, businessId: string, suspended: boolean): Promise<Member[]> {
  const rows = await tx<{ userId: string; role: string; extraPermissions: string[]; revokedPermissions: string[]; rolePermissions: string[] }[]>`
    select m.user_id, m.role, m.extra_permissions, m.revoked_permissions,
           coalesce((select array_agg(rp.permission) from app.role_permissions rp where rp.role = m.role), '{}') as role_permissions
    from app.business_members m
    join app.profiles p on p.id = m.user_id and p.deleted_at is null
    where m.business_id = ${businessId} and m.status = 'active'`;
  return rows.map((r) => ({
    userId: r.userId,
    role: r.role,
    permissions: effectivePermissions(r.rolePermissions, r.extraPermissions, r.revokedPermissions, suspended),
  }));
}

function inAudience(m: Member, type: NotificationType, ownerId: string): boolean {
  const audience = AUDIENCE[type];
  if (audience === "owner") return m.userId === ownerId;
  return audience.some((p) => m.permissions.has(p));
}

const OPEN = [...OPEN_ORDER_STATUSES] as string[];

/** Creates any due notifications for one business. Safe to run repeatedly. */
export async function generateBusinessNotifications(businessId: string, now: Date = new Date()): Promise<{ created: number }> {
  if (!isUuid(businessId)) return { created: 0 };
  return withSystem(async (tx) => {
    const [biz] = await tx<
      { id: string; timezone: string; currency: string; ownerId: string; isDemo: boolean; status: string; inventoryEnabled: boolean }[]
    >`
      select b.id, b.timezone, b.currency, b.owner_id, b.is_demo, b.status, coalesce(s.inventory_enabled, false) as inventory_enabled
      from app.businesses b left join app.business_settings s on s.business_id = b.id
      where b.id = ${businessId} and b.deleted_at is null`;
    if (!biz) return { created: 0 };
    const members = await loadMembers(tx, biz.id, biz.status === "suspended");
    if (members.length === 0) return { created: 0 };
    const prefs = await tx<{ userId: string; type: string }[]>`
      select user_id, type from app.notification_preferences
      where business_id = ${biz.id} and channel = 'in_app' and not enabled`;
    const muted = new Set(prefs.map((p) => `${p.userId}:${p.type}`));
    const tz = biz.timezone;
    const today = todayInZone(tz, now);
    const tomorrow = addDaysIso(today, 1);
    const rows: NotificationInsert[] = [];
    const money = (minor: number, locale: "ar" | "en") => formatMoney(minor, biz.currency, { locale });

    const add = (m: Member, type: NotificationType, key: string, template: string, values: { ar: Values; en: Values }, link: string) => {
      if (!inAudience(m, type, biz.ownerId) || muted.has(`${m.userId}:${type}`)) return;
      rows.push({ business_id: biz.id, user_id: m.userId, type, link, dedupe_key: `${type}:${key}:${m.userId}`, ...renderTemplate(template, values) });
    };

    // 1. Orders due tomorrow: a summary for staff who see all orders; their own count for assigned staff.
    const [due] = await tx<{ count: number }[]>`
      select count(*)::int as count from app.orders
      where business_id = ${biz.id} and deleted_at is null and delivery_date = ${tomorrow}::date and status = any(${OPEN})`;
    const assigned = await tx<{ userId: string; count: number }[]>`
      select user_id, count(distinct id)::int as count from (
        select o.id, o.assigned_to as user_id from app.orders o
        where o.business_id = ${biz.id} and o.deleted_at is null and o.status = any(${OPEN}) and o.assigned_to is not null
          and coalesce(o.prep_date, o.delivery_date, o.order_date) = ${tomorrow}::date
        union all
        select o.id, o.driver_id from app.orders o
        where o.business_id = ${biz.id} and o.deleted_at is null and o.status = any(${OPEN}) and o.driver_id is not null
          and o.delivery_date = ${tomorrow}::date
      ) x group by user_id`;
    const assignedCount = new Map(assigned.map((a) => [a.userId, a.count]));
    const dateText = { ar: formatDate(tomorrow, "ar", { style: "weekday" }), en: formatDate(tomorrow, "en", { style: "weekday" }) };
    for (const m of members) {
      if (m.permissions.has("orders.read")) {
        if ((due?.count ?? 0) > 0) {
          const v = { count: due!.count };
          add(m, "due_tomorrow", tomorrow, "due_tomorrow", { ar: { ...v, date: dateText.ar }, en: { ...v, date: dateText.en } }, "/app/orders?attention=due_tomorrow");
        }
      } else {
        const count = assignedCount.get(m.userId) ?? 0;
        if (count > 0) {
          add(m, "due_tomorrow", tomorrow, "due_tomorrow_assigned", { ar: { count, date: dateText.ar }, en: { count, date: dateText.en } }, "/app/dashboard");
        }
      }
    }

    // 2. Overdue deliveries: one reminder a day while any open order is past its delivery date.
    const [overdue] = await tx<{ count: number }[]>`
      select count(*)::int as count from app.orders
      where business_id = ${biz.id} and deleted_at is null and delivery_date < ${today}::date and status = any(${OPEN})`;
    if ((overdue?.count ?? 0) > 0) {
      for (const m of members) add(m, "overdue", today, "overdue", { ar: { count: overdue!.count }, en: { count: overdue!.count } }, "/app/orders?attention=overdue");
    }

    // 3. Completed orders still unpaid after 3 days: once per order.
    const unpaid = await tx<{ id: string; orderNumber: string; customerName: string | null; outstandingMinor: number; completedAt: Date }[]>`
      select id, order_number, customer_name, outstanding_minor, completed_at from app.orders
      where business_id = ${biz.id} and deleted_at is null and status = 'completed' and outstanding_minor > 0
        and completed_at < ${new Date(now.getTime() - UNPAID_AFTER_DAYS * DAY_MS)}
        and completed_at >= ${new Date(now.getTime() - UNPAID_LOOKBACK_DAYS * DAY_MS)}
      order by completed_at limit 50`;
    for (const o of unpaid) {
      const days = daysBetween(todayInZone(tz, o.completedAt), today);
      const base = { number: o.orderNumber, days };
      const values = {
        ar: { ...base, customer: o.customerName ?? translators.ar("walkIn"), amount: money(o.outstandingMinor, "ar") },
        en: { ...base, customer: o.customerName ?? translators.en("walkIn"), amount: money(o.outstandingMinor, "en") },
      };
      for (const m of members) add(m, "unpaid", o.id, "unpaid", values, `/app/orders/${o.id}`);
    }

    // 4. Low stock: at most once a week per product while it stays low.
    if (biz.inventoryEnabled) {
      const low = await tx<{ id: string; nameAr: string; nameEn: string | null; stock: number; threshold: number }[]>`
        select p.id, p.name_ar, p.name_en, coalesce(v.stock, p.stock_quantity)::int as stock, p.low_stock_threshold as threshold
        from app.products p
        left join lateral (
          select sum(pv.stock_quantity) as stock from app.product_variants pv where pv.product_id = p.id and pv.is_active
        ) v on true
        where p.business_id = ${biz.id} and p.deleted_at is null and p.is_active and p.track_inventory
          and p.low_stock_threshold is not null and coalesce(v.stock, p.stock_quantity) <= p.low_stock_threshold
        limit 50`;
      const week = weekStart(today);
      for (const p of low) {
        const base = { stock: p.stock, threshold: p.threshold };
        const values = { ar: { ...base, name: p.nameAr }, en: { ...base, name: p.nameEn ?? p.nameAr } };
        for (const m of members) add(m, "low_stock", `${p.id}:${week}`, "low_stock", values, "/app/inventory");
      }
    }

    // 5. Daftar subscription (owner only, real businesses): trial ending, cancelled plan ending, grace period ending.
    if (!biz.isDemo) {
      const subs = await tx<
        { id: string; status: string; trialEndsAt: Date | null; currentPeriodEnd: Date | null; graceUntil: Date | null; cancelAtPeriodEnd: boolean }[]
      >`
        select id, status, trial_ends_at, current_period_end, grace_until, cancel_at_period_end from app.subscriptions
        where owner_id = ${biz.ownerId} and status in ('trialing', 'active', 'past_due')`;
      const horizon = now.getTime() + SUBSCRIPTION_NOTICE_DAYS * DAY_MS;
      for (const s of subs) {
        let template: string | null = null;
        let end: Date | null = null;
        if (s.status === "trialing" && s.trialEndsAt) [template, end] = ["trial_ending", s.trialEndsAt];
        else if (s.status === "active" && s.cancelAtPeriodEnd && s.currentPeriodEnd) [template, end] = ["subscription_expiring", s.currentPeriodEnd];
        else if (s.status === "past_due" && s.graceUntil) [template, end] = ["grace_ending", s.graceUntil];
        if (!template || !end || end.getTime() <= now.getTime() || end.getTime() > horizon) continue;
        const days = Math.max(1, Math.ceil((end.getTime() - now.getTime()) / DAY_MS));
        const endDate = todayInZone(tz, end);
        const values = {
          ar: { days, date: formatDate(endDate, "ar") },
          en: { days, date: formatDate(endDate, "en") },
        };
        for (const m of members) add(m, "subscription", `${template}:${s.id}:${endDate}`, template, values, "/app/subscription");
      }
    }

    if (rows.length === 0) return { created: 0 };
    const inserted = await tx`
      insert into app.notifications ${tx(rows)}
      on conflict (business_id, dedupe_key) do nothing
      returning id`;
    return { created: inserted.length };
  });
}

/**
 * On-demand generation for one business (dashboard visit). Runs at most once an hour per business: the
 * timestamp in app.notification_runs is claimed atomically, so concurrent visits do not both run it.
 */
export async function refreshBusinessNotifications(businessId: string): Promise<boolean> {
  if (!isUuid(businessId)) return false;
  const claimed = await withSystem((tx) => tx`
    insert into app.notification_runs as r (business_id, generated_at) values (${businessId}, now())
    on conflict (business_id) do update set generated_at = now()
      where r.generated_at < now() - interval '1 hour'
    returning business_id`);
  if (claimed.length === 0) return false;
  await generateBusinessNotifications(businessId);
  return true;
}

/** Cron: every active business, then email copies. One failing business does not stop the others. */
export async function runNotificationsCron(now: Date = new Date()) {
  const businesses = await withSystem((tx) => tx<{ id: string }[]>`
    select id from app.businesses where deleted_at is null order by created_at`);
  let created = 0;
  let failed = 0;
  for (const b of businesses) {
    try {
      created += (await generateBusinessNotifications(b.id, now)).created;
      await withSystem((tx) => tx`
        insert into app.notification_runs (business_id, generated_at) values (${b.id}, now())
        on conflict (business_id) do update set generated_at = now()`);
    } catch (error) {
      failed++;
      console.error("[daftar] notifications failed for business", b.id, error);
    }
  }
  const email = await deliverNotificationEmails(now);
  return { businesses: businesses.length, created, failed, email };
}

// ---------------------------------------------------------------------------
// Email copies (cron only)
// ---------------------------------------------------------------------------

const EMAIL_WINDOW_DAYS = 2;

/**
 * Sends email copies of new notifications to members who turned email on for that type. Notifications that
 * fall inside the business's quiet hours wait for the next run; read, unwanted or stale ones are marked handled.
 */
export async function deliverNotificationEmails(now: Date = new Date()): Promise<{ sent: number; deferred: number; skipped: number }> {
  const since = new Date(now.getTime() - EMAIL_WINDOW_DAYS * DAY_MS);
  const rows = await withSystem((tx) => tx<
    {
      id: string;
      titleAr: string;
      titleEn: string;
      bodyAr: string | null;
      bodyEn: string | null;
      link: string | null;
      readAt: Date | null;
      email: string;
      locale: "ar" | "en";
      businessName: string;
      timezone: string;
      quietHoursStart: string | null;
      quietHoursEnd: string | null;
      wantsEmail: boolean;
    }[]
  >`
    select n.id, n.title_ar, n.title_en, n.body_ar, n.body_en, n.link, n.read_at, p.email, p.locale,
           b.name as business_name, b.timezone, s.quiet_hours_start::text, s.quiet_hours_end::text,
           exists (select 1 from app.notification_preferences np
                   where np.user_id = n.user_id and np.business_id = n.business_id and np.type = n.type
                     and np.channel = 'email' and np.enabled) as wants_email
    from app.notifications n
    join app.profiles p on p.id = n.user_id and p.deleted_at is null
    join app.businesses b on b.id = n.business_id and b.deleted_at is null
    left join app.business_settings s on s.business_id = n.business_id
    where n.emailed_at is null and n.user_id is not null and n.created_at >= ${since}
    order by n.created_at
    limit 500`);
  let sent = 0;
  let deferred = 0;
  let skipped = 0;
  const handled: string[] = [];
  const appUrl = env().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  for (const n of rows) {
    if (!n.wantsEmail || n.readAt) {
      handled.push(n.id);
      skipped++;
      continue;
    }
    const localTime = format(new TZDate(now.getTime(), n.timezone), "HH:mm");
    if (inQuietHours(localTime, n.quietHoursStart, n.quietHoursEnd)) {
      deferred++;
      continue;
    }
    const en = n.locale === "en";
    const title = en ? n.titleEn : n.titleAr;
    const body = (en ? n.bodyEn : n.bodyAr) ?? "";
    const link = safeLink(n.link);
    const url = link ? `${appUrl}${link}` : `${appUrl}/app/notifications`;
    const t = translators[en ? "en" : "ar"];
    try {
      await sendEmail({
        to: n.email,
        subject: `${title} · ${n.businessName}`,
        text: `${title}\n\n${body}\n\n${t("email.open")}: ${url}\n\n${t("email.footer")}`,
        html: `<div dir="${en ? "ltr" : "rtl"}" style="font-family:system-ui,sans-serif;line-height:1.6">
<p style="color:#64716c;margin:0">${escapeHtml(n.businessName)}</p>
<h2 style="margin:4px 0 8px">${escapeHtml(title)}</h2>
<p>${escapeHtml(body)}</p>
<p><a href="${escapeHtml(url)}">${escapeHtml(t("email.open"))}</a></p>
<p style="color:#64716c;font-size:13px">${escapeHtml(t("email.footer"))}</p></div>`,
        idempotencyKey: n.id,
      });
      handled.push(n.id);
      sent++;
    } catch (error) {
      console.error("[daftar] notification email failed", n.id, error);
    }
  }
  await withSystem(async (tx) => {
    if (handled.length) await tx`update app.notifications set emailed_at = now() where id = any(${handled}::uuid[])`;
    // Older than the window: never emailed now; mark handled so the pending index stays small.
    await tx`update app.notifications set emailed_at = now() where emailed_at is null and user_id is not null and created_at < ${since}`;
  });
  return { sent, deferred, skipped };
}

// ---------------------------------------------------------------------------
// Reading and preferences (signed-in user, RLS applies)
// ---------------------------------------------------------------------------

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: Date | null;
  createdAt: Date;
}

export async function listNotifications(
  ctx: BusinessContext,
  locale: string,
  opts: { page?: string | number; unreadOnly?: boolean } = {},
): Promise<Page<NotificationItem> & { unread: number }> {
  const { page, limit, offset } = pageParams(opts.page, 30);
  const en = locale === "en";
  return tenantTx(ctx, async (tx) => {
    const mine = tx`n.business_id = ${ctx.business.id} and (n.user_id is null or n.user_id = ${ctx.userId})`;
    const [counts] = await tx<{ total: number; unread: number }[]>`
      select count(*)::int as total, count(*) filter (where n.read_at is null)::int as unread
      from app.notifications n where ${mine}`;
    const rows = await tx<(Omit<NotificationItem, "title" | "body"> & { titleAr: string; titleEn: string; bodyAr: string | null; bodyEn: string | null })[]>`
      select n.id, n.type, n.title_ar, n.title_en, n.body_ar, n.body_en, n.link, n.read_at, n.created_at
      from app.notifications n
      where ${mine} ${opts.unreadOnly ? tx`and n.read_at is null` : tx``}
      order by (n.read_at is null) desc, n.created_at desc
      limit ${limit} offset ${offset}`;
    const items = rows.map((r) => ({
      id: r.id,
      type: r.type,
      title: en ? r.titleEn : r.titleAr,
      body: en ? r.bodyEn : r.bodyAr,
      link: safeLink(r.link),
      readAt: r.readAt,
      createdAt: r.createdAt,
    }));
    const total = opts.unreadOnly ? (counts?.unread ?? 0) : (counts?.total ?? 0);
    return { ...toPage(items, total, page, limit), unread: counts?.unread ?? 0 };
  });
}

/** Marks one notification read and returns where it points (validated same-site path). */
export async function markNotificationRead(ctx: BusinessContext, id: string): Promise<{ link: string | null }> {
  if (!isUuid(id)) throw new AppError("not_found");
  return tenantTx(ctx, async (tx) => {
    const [row] = await tx<{ link: string | null }[]>`
      update app.notifications set read_at = coalesce(read_at, now())
      where id = ${id} and business_id = ${ctx.business.id} and (user_id is null or user_id = ${ctx.userId})
      returning link`;
    if (!row) throw new AppError("not_found");
    return { link: safeLink(row.link) };
  });
}

export async function markAllNotificationsRead(ctx: BusinessContext): Promise<{ updated: number }> {
  return tenantTx(ctx, async (tx) => {
    const rows = await tx`
      update app.notifications set read_at = now()
      where business_id = ${ctx.business.id} and (user_id is null or user_id = ${ctx.userId}) and read_at is null
      returning id`;
    return { updated: rows.length };
  });
}

/** Types this member can receive (others are not offered in settings). */
export function notificationTypesFor(ctx: BusinessContext): NotificationType[] {
  return NOTIFICATION_TYPES.filter((type) => {
    const audience = AUDIENCE[type];
    if (audience === "owner") return ctx.business.ownerId === ctx.userId && !ctx.business.isDemo;
    return audience.some((p) => can(ctx, p));
  });
}

export interface NotificationPreference {
  type: NotificationType;
  inApp: boolean;
  email: boolean;
}

/** In-app is on and email is off unless the member changed it. */
export async function getNotificationPreferences(ctx: BusinessContext): Promise<NotificationPreference[]> {
  const types = notificationTypesFor(ctx);
  const rows = await tenantTx(ctx, (tx) => tx<{ type: string; channel: string; enabled: boolean }[]>`
    select type, channel, enabled from app.notification_preferences
    where user_id = ${ctx.userId} and business_id = ${ctx.business.id}`);
  const get = (type: string, channel: string) => rows.find((r) => r.type === type && r.channel === channel)?.enabled;
  return types.map((type) => ({ type, inApp: get(type, "in_app") ?? true, email: get(type, "email") ?? false }));
}

const preferencesSchema = z
  .array(z.object({ type: z.enum(NOTIFICATION_TYPES), inApp: z.boolean(), email: z.boolean() }))
  .max(NOTIFICATION_TYPES.length);

export async function saveNotificationPreferences(ctx: BusinessContext, raw: unknown): Promise<NotificationPreference[]> {
  const parsed = preferencesSchema.safeParse(raw);
  if (!parsed.success) throw new AppError("validation", "preferences");
  const allowed = new Set(notificationTypesFor(ctx));
  const values = parsed.data
    .filter((p) => allowed.has(p.type))
    .flatMap((p) => [
      { user_id: ctx.userId, business_id: ctx.business.id, type: p.type, channel: "in_app", enabled: p.inApp },
      // Email copies follow in-app notifications, so email needs in-app.
      { user_id: ctx.userId, business_id: ctx.business.id, type: p.type, channel: "email", enabled: p.inApp && p.email },
    ]);
  if (values.length > 0) {
    await tenantTx(ctx, (tx) => tx`
      insert into app.notification_preferences ${tx(values)}
      on conflict (user_id, business_id, type, channel) do update set enabled = excluded.enabled`);
  }
  return getNotificationPreferences(ctx);
}
