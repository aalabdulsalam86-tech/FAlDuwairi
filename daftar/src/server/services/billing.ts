import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { addDays, addHours } from "date-fns";
import { isUuid, withSystem, withUser, type Tx } from "@/server/db";
import { AppError } from "@/server/errors";
import { tenantTx, type BusinessContext } from "@/server/context";
import { rateLimit } from "@/server/rate-limit";
import { TRIAL_DAYS, TRIAL_PLAN } from "@/lib/entitlements";
import { checkoutInputSchema, previewInputSchema, sandboxOutcomeSchema, scheduleChangeSchema } from "@/lib/validation/billing";
import { fieldErrors } from "@/lib/validation/common";
import { activeProvider, billingAvailability } from "@/server/billing";
import {
  applyPaidCheckout,
  CHECKOUT_COLUMNS,
  lockCurrentSubscription,
  SUBSCRIPTION_COLUMNS,
  type CheckoutRow,
} from "@/server/billing/apply";
import {
  checkCoupon,
  couponDiscount,
  couponStillApplies,
  planAction,
  priceFor,
  type CouponProblem,
  type CouponRow,
  type PlanAction,
  type PlanRow,
  type SubscriptionRow,
  type Usage,
} from "@/server/billing/logic";
import { buildSandboxDelivery, sandboxSecret } from "@/server/billing/sandbox";
import { handleBillingWebhook } from "@/server/billing/webhook";
import type { BillingInterval } from "@/server/billing/types";
import { audit, businessMonth } from "./common";

/**
 * Daftar subscription billing for merchants (System A). The subscription belongs to the business OWNER
 * and covers every business they own. Only the owner changes it; billing state that involves money changes
 * only in the verified webhook handler (src/server/billing/webhook.ts).
 *
 * Reads go through tenantTx (RLS: owners see their own subscription, invoices and checkouts). Writes to
 * owner-level billing tables (not writable by app_user) use withSystem with ids taken from the session
 * (ctx.userId), never from the client, after the owner check below.
 */

const CHECKOUT_TTL_HOURS = 2;
/** Paying for the next period of the same plan opens this many days before the period ends. */
export const RENEW_WINDOW_DAYS = 14;

/** Whether "pay for the next period" is offered (same plan and interval, active, period ending soon). */
export function canRenew(sub: Pick<SubscriptionRow, "status" | "currentPeriodEnd" | "provider">, now: Date = new Date()): boolean {
  if (sub.status !== "active" || sub.provider === "comp" || !sub.currentPeriodEnd) return false;
  return sub.currentPeriodEnd.getTime() - now.getTime() <= RENEW_WINDOW_DAYS * 86_400_000;
}

function assertOwner(ctx: BusinessContext): void {
  if (!ctx.permissions.has("billing.manage") || ctx.business.ownerId !== ctx.userId) throw new AppError("forbidden", "billing owner only");
}

function parse<S extends z.ZodType>(schema: S, raw: unknown): z.output<S> {
  const r = schema.safeParse(raw);
  if (!r.success) throw new AppError("validation", "invalid billing input", { fieldErrors: fieldErrors(r.error) });
  return r.data;
}

const PLAN_COLUMNS = `id, name_ar, name_en, price_monthly_minor, price_yearly_minor, currency, limits, features, is_public, sort`;

async function loadPlans(tx: Tx): Promise<PlanRow[]> {
  const rows = await tx.unsafe<PlanRow[]>(`select ${PLAN_COLUMNS} from app.plans order by sort`);
  return rows.map((p) => ({ ...p, currency: p.currency.trim() }));
}

// ---------------------------------------------------------------------------
// Overview (subscription page)
// ---------------------------------------------------------------------------

export interface InvoiceListRow {
  id: string;
  number: string;
  planId: string;
  billingInterval: BillingInterval;
  amountMinor: number;
  discountMinor: number;
  currency: string;
  status: "open" | "paid" | "failed" | "void";
  periodStart: Date;
  periodEnd: Date;
  paidAt: Date | null;
  createdAt: Date;
}

export interface SubscriptionOverview {
  isOwner: boolean;
  plans: PlanRow[];
  /** The owner's current subscription (trialing / active / past_due), else the most recent one. */
  subscription: SubscriptionRow | null;
  usage: Usage;
  invoices: InvoiceListRow[];
  lastCheckout: { id: string; status: CheckoutRow["status"]; planId: string; createdAt: Date } | null;
  actions: Record<string, Record<BillingInterval, PlanAction>>;
  availability: ReturnType<typeof billingAvailability>;
}

export async function getSubscriptionOverview(ctx: BusinessContext): Promise<SubscriptionOverview> {
  const isOwner = ctx.business.ownerId === ctx.userId;
  const month = businessMonth(ctx);
  return tenantTx(ctx, async (tx) => {
    const plans = await loadPlans(tx);
    const [sub] = isOwner
      ? await tx.unsafe<SubscriptionRow[]>(
          `select ${SUBSCRIPTION_COLUMNS} from app.subscriptions where owner_id = $1
           order by (status in ('trialing', 'active', 'past_due')) desc, created_at desc limit 1`,
          [ctx.userId],
        )
      : [];
    // Demo orders are not counted against a plan (the counter stays at zero), so show what the demo's records hold.
    const [orders] = ctx.business.isDemo
      ? await tx<{ value: number }[]>`select count(*)::int as value from app.orders
          where business_id = ${ctx.business.id} and status <> 'draft' and deleted_at is null
            and to_char(created_at at time zone ${ctx.business.timezone}, 'YYYY-MM') = ${month}`
      : await tx<{ value: number }[]>`select coalesce(sum(value), 0)::int as value from app.usage_counters
          where business_id = ${ctx.business.id} and metric = 'orders' and period = ${month}`;
    const [products] = await tx<{ count: number }[]>`select count(*)::int as count from app.products
      where business_id = ${ctx.business.id} and deleted_at is null`;
    const [users] = await tx<{ count: number }[]>`select count(*)::int as count from app.business_members
      where business_id = ${ctx.business.id} and status = 'active'`;
    const [businesses] = await tx<{ count: number }[]>`select count(*)::int as count from app.businesses
      where owner_id = ${ctx.business.ownerId} and deleted_at is null and not is_demo`;
    const invoices = isOwner
      ? await tx<InvoiceListRow[]>`select id, number, plan_id, billing_interval, amount_minor, discount_minor, currency, status,
            period_start, period_end, paid_at, created_at
          from app.subscription_invoices where owner_id = ${ctx.userId} order by created_at desc limit 36`
      : [];
    const [lastCheckout] = isOwner
      ? await tx<NonNullable<SubscriptionOverview["lastCheckout"]>[]>`select id, status, plan_id, created_at from app.billing_checkouts
          where owner_id = ${ctx.userId} and provider <> 'internal' order by created_at desc limit 1`
      : [];
    const current = sub && ["trialing", "active", "past_due"].includes(sub.status) ? sub : null;
    const sorts = new Map(plans.map((p) => [p.id, p]));
    const actions: SubscriptionOverview["actions"] = {};
    for (const p of plans) {
      actions[p.id] = { month: planAction(current, p, "month", sorts), year: planAction(current, p, "year", sorts) };
    }
    return {
      isOwner,
      plans: plans.filter((p) => p.isPublic || p.id === sub?.planId),
      subscription: sub ?? null,
      usage: {
        ordersPerMonth: orders?.value ?? 0,
        products: products?.count ?? 0,
        users: users?.count ?? 0,
        businesses: businesses?.count ?? 0,
      },
      invoices: invoices.map((i) => ({ ...i, currency: i.currency.trim() })),
      lastCheckout: lastCheckout ?? null,
      actions,
      availability: billingAvailability(),
    };
  });
}

// ---------------------------------------------------------------------------
// Checkout
// ---------------------------------------------------------------------------

export interface CheckoutQuote {
  planId: string;
  interval: BillingInterval;
  amountMinor: number;
  discountMinor: number;
  totalMinor: number;
  currency: string;
  coupon: { id: string; code: string; automatic: boolean } | null;
  couponProblem: CouponProblem | null;
}

const COUPON_COLUMNS = `id, code, percent_off, amount_off_minor, duration, duration_months, max_redemptions, redeemed_count,
  valid_from, valid_until, applies_to_plans, is_active`;

/** Price for one period of a plan, with the coupon typed by the owner or one still running on their subscription. */
async function quote(
  tx: Tx,
  ownerId: string,
  planId: string,
  interval: BillingInterval,
  couponCode: string | null,
  current: SubscriptionRow | null,
  now: Date,
): Promise<CheckoutQuote> {
  const [plan] = await tx.unsafe<PlanRow[]>(`select ${PLAN_COLUMNS} from app.plans where id = $1`, [planId]);
  if (!plan || plan.id === "free" || !plan.isPublic) throw new AppError("validation", "plan not available");
  const amountMinor = priceFor(plan, interval);
  const currency = plan.currency.trim();
  let coupon: CouponRow | null = null;
  let couponProblem: CouponProblem | null = null;
  let automatic = false;
  if (couponCode) {
    [coupon = null] = await tx.unsafe<CouponRow[]>(`select ${COUPON_COLUMNS} from app.coupons where code = $1`, [couponCode]);
    const [redeemed] = coupon
      ? await tx`select 1 from app.coupon_redemptions where coupon_id = ${coupon.id} and owner_id = ${ownerId}`
      : [];
    couponProblem = checkCoupon(coupon, { planId, now, alreadyRedeemed: Boolean(redeemed) });
    if (couponProblem) coupon = null;
  } else if (current?.couponId) {
    // A repeating/forever coupon already redeemed on this subscription keeps applying while it lasts.
    const [c] = await tx.unsafe<(CouponRow & { redeemedAt: Date | null })[]>(
      `select ${COUPON_COLUMNS.replace(/(\w+)/g, "c.$1")}, r.created_at as redeemed_at
       from app.coupons c left join app.coupon_redemptions r on r.coupon_id = c.id and r.owner_id = $2
       where c.id = $1`,
      [current.couponId, ownerId],
    );
    if (
      c?.redeemedAt &&
      couponStillApplies(c, c.redeemedAt, now) &&
      (c.appliesToPlans.length === 0 || c.appliesToPlans.includes(planId))
    ) {
      coupon = c;
      automatic = true;
    }
  }
  const discountMinor = coupon ? couponDiscount(coupon, amountMinor) : 0;
  return {
    planId,
    interval,
    amountMinor,
    discountMinor,
    totalMinor: amountMinor - discountMinor,
    currency,
    coupon: coupon ? { id: coupon.id, code: coupon.code, automatic } : null,
    couponProblem,
  };
}

export async function previewCheckout(ctx: BusinessContext, raw: unknown): Promise<CheckoutQuote> {
  assertOwner(ctx);
  const input = parse(previewInputSchema, raw);
  if (input.couponCode) await rateLimit(`coupon:${ctx.userId}`, 20, 600);
  return withSystem(async (tx) => {
    const [current] = await tx.unsafe<SubscriptionRow[]>(
      `select ${SUBSCRIPTION_COLUMNS} from app.subscriptions where owner_id = $1 and status in ('trialing', 'active', 'past_due')`,
      [ctx.userId],
    );
    return quote(tx, ctx.userId, input.planId, input.interval, input.couponCode, current ?? null, new Date());
  });
}

export async function startCheckout(ctx: BusinessContext, raw: unknown): Promise<{ checkoutUrl: string; checkoutId: string }> {
  assertOwner(ctx);
  if (ctx.business.isDemo) throw new AppError("invalid_state", "demo business", { reason: "demo" });
  const input = parse(checkoutInputSchema, raw);
  const availability = billingAvailability();
  if (!availability.available) throw new AppError("invalid_state", "billing unavailable", { reason: "billing_unavailable" });
  await rateLimit(`checkout:${ctx.userId}`, 20, 3600);
  const now = new Date();

  // Same idempotency key again (double submit): reuse the open checkout.
  const [existing] = await withSystem((tx) =>
    tx.unsafe<CheckoutRow[]>(`select ${CHECKOUT_COLUMNS} from app.billing_checkouts where owner_id = $1 and idempotency_key = $2`, [
      ctx.userId,
      input.idempotencyKey,
    ]),
  );
  if (existing) {
    if (existing.status === "open" && existing.provider === "sandbox") {
      return { checkoutId: existing.id, checkoutUrl: `/billing/sandbox/checkout?ref=${existing.providerReference}` };
    }
    throw new AppError("conflict", "checkout already used");
  }

  const q = await withSystem(async (tx) => {
    const [current] = await tx.unsafe<SubscriptionRow[]>(
      `select ${SUBSCRIPTION_COLUMNS} from app.subscriptions where owner_id = $1 and status in ('trialing', 'active', 'past_due')`,
      [ctx.userId],
    );
    const plans = new Map((await loadPlans(tx)).map((p) => [p.id, p]));
    const target = plans.get(input.planId);
    const action = target ? planAction(current ?? null, target, input.interval, plans) : "none";
    if (action !== "checkout" && !(action === "current" && current && canRenew(current, now))) {
      throw new AppError("invalid_state", "plan change is not a checkout", { reason: "not_checkout" });
    }
    return quote(tx, ctx.userId, input.planId, input.interval, input.couponCode, current ?? null, now);
  });
  if (q.couponProblem) {
    throw new AppError("validation", "coupon rejected", { fieldErrors: { couponCode: `coupon.${q.couponProblem}` } });
  }

  const checkoutId = randomUUID();
  const returnUrl = `/app/subscription/return?checkout=${checkoutId}`;

  // Nothing to charge (a 100% coupon): no provider page and no webhook; applied directly.
  if (q.totalMinor === 0) {
    await withSystem(async (tx) => {
      const [row] = await tx.unsafe<CheckoutRow[]>(
        `insert into app.billing_checkouts (id, owner_id, plan_id, billing_interval, coupon_id, amount_minor, discount_minor,
           total_minor, currency, provider, provider_reference, idempotency_key, expires_at)
         values ($1, $2, $3, $4, $5, $6, $7, 0, $8, 'internal', $9, $10, $11)
         returning ${CHECKOUT_COLUMNS}`,
        [checkoutId, ctx.userId, q.planId, q.interval, q.coupon?.id ?? null, q.amountMinor, q.discountMinor, q.currency,
          `free_${checkoutId}`, input.idempotencyKey, addHours(now, CHECKOUT_TTL_HOURS)],
      );
      await applyPaidCheckout(tx, row!, { transactionId: `free_${checkoutId}`, amountMinor: 0, currency: q.currency, raw: null }, now);
      await audit(tx, ctx, "billing.checkout_free", "billing_checkout", checkoutId, { planId: q.planId, interval: q.interval, coupon: q.coupon?.code });
    });
    return { checkoutId, checkoutUrl: returnUrl };
  }

  const provider = activeProvider();
  const created = await provider.createCheckout({
    ownerId: ctx.userId,
    planId: q.planId,
    interval: q.interval,
    couponCode: q.coupon?.code ?? null,
    amountMinor: q.totalMinor,
    currency: q.currency,
    successUrl: returnUrl,
    cancelUrl: `/app/subscription?checkout=canceled`,
    idempotencyKey: input.idempotencyKey,
  });
  await withSystem(async (tx) => {
    await tx`insert into app.billing_checkouts (id, owner_id, plan_id, billing_interval, coupon_id, amount_minor, discount_minor,
        total_minor, currency, provider, provider_reference, idempotency_key, expires_at)
      values (${checkoutId}, ${ctx.userId}, ${q.planId}, ${q.interval}, ${q.coupon?.id ?? null}, ${q.amountMinor}, ${q.discountMinor},
        ${q.totalMinor}, ${q.currency}, ${provider.name}, ${created.providerReference}, ${input.idempotencyKey},
        ${addHours(now, CHECKOUT_TTL_HOURS)})`;
    await audit(tx, ctx, "billing.checkout_started", "billing_checkout", checkoutId, {
      planId: q.planId,
      interval: q.interval,
      totalMinor: q.totalMinor,
      provider: provider.name,
      coupon: q.coupon?.code ?? null,
    });
  });
  return { checkoutId, checkoutUrl: created.checkoutUrl };
}

// ---------------------------------------------------------------------------
// Cancel / resume / scheduled changes (no money moves)
// ---------------------------------------------------------------------------

export async function cancelAtPeriodEnd(ctx: BusinessContext): Promise<void> {
  assertOwner(ctx);
  await withSystem(async (tx) => {
    const sub = await lockCurrentSubscription(tx, ctx.userId);
    if (!sub || sub.status !== "active" || sub.cancelAtPeriodEnd) throw new AppError("invalid_state");
    await tx`update app.subscriptions set cancel_at_period_end = true, canceled_at = now(), scheduled_plan_id = null,
        scheduled_interval = null where id = ${sub.id}`;
    await audit(tx, ctx, "billing.cancel_at_period_end", "subscription", sub.id, { planId: sub.planId, periodEnd: sub.currentPeriodEnd });
  });
}

export async function resumeSubscription(ctx: BusinessContext): Promise<void> {
  assertOwner(ctx);
  await withSystem(async (tx) => {
    const sub = await lockCurrentSubscription(tx, ctx.userId);
    if (!sub || sub.status !== "active" || !sub.cancelAtPeriodEnd) throw new AppError("invalid_state");
    if (sub.currentPeriodEnd && sub.currentPeriodEnd.getTime() <= Date.now()) throw new AppError("invalid_state");
    await tx`update app.subscriptions set cancel_at_period_end = false, canceled_at = null where id = ${sub.id}`;
    await audit(tx, ctx, "billing.resumed", "subscription", sub.id, { planId: sub.planId });
  });
}

/** Downgrade (or yearly → monthly) at the end of the paid period. Nothing is deleted, nothing is charged now. */
export async function scheduleChange(ctx: BusinessContext, raw: unknown): Promise<void> {
  assertOwner(ctx);
  const input = parse(scheduleChangeSchema, raw);
  await withSystem(async (tx) => {
    const sub = await lockCurrentSubscription(tx, ctx.userId);
    const plans = new Map((await loadPlans(tx)).map((p) => [p.id, p]));
    const target = plans.get(input.planId);
    if (!sub || !target) throw new AppError("invalid_state");
    const action = planAction(sub, target, input.interval, plans);
    if (action === "cancel") {
      await tx`update app.subscriptions set cancel_at_period_end = true, canceled_at = now(), scheduled_plan_id = null,
          scheduled_interval = null where id = ${sub.id}`;
    } else if (action === "schedule") {
      await tx`update app.subscriptions set scheduled_plan_id = ${input.planId}, scheduled_interval = ${input.interval},
          cancel_at_period_end = false, canceled_at = null where id = ${sub.id}`;
    } else {
      throw new AppError("invalid_state", "not a scheduled change", { reason: "not_schedule" });
    }
    await audit(tx, ctx, "billing.change_scheduled", "subscription", sub.id, {
      from: sub.planId,
      to: input.planId,
      interval: input.interval,
      effectiveAt: sub.currentPeriodEnd,
    });
  });
}

export async function cancelScheduledChange(ctx: BusinessContext): Promise<void> {
  assertOwner(ctx);
  await withSystem(async (tx) => {
    const sub = await lockCurrentSubscription(tx, ctx.userId);
    if (!sub || !sub.scheduledPlanId) throw new AppError("invalid_state");
    await tx`update app.subscriptions set scheduled_plan_id = null, scheduled_interval = null where id = ${sub.id}`;
    await audit(tx, ctx, "billing.change_unscheduled", "subscription", sub.id, { scheduled: sub.scheduledPlanId });
  });
}

// ---------------------------------------------------------------------------
// Owner-scoped reads by id (return page, sandbox page, printable invoice): RLS limits rows to the owner.
// ---------------------------------------------------------------------------

export interface CheckoutView extends CheckoutRow {
  failureReason: string | null;
  completedAt: Date | null;
  planNameAr: string;
  planNameEn: string;
  couponCode: string | null;
  invoiceId: string | null;
  invoiceNumber: string | null;
}

export async function getCheckoutForOwner(userId: string, by: { id?: string; reference?: string }): Promise<CheckoutView | null> {
  if (by.id !== undefined && !isUuid(by.id)) return null;
  if (by.id === undefined && !by.reference) return null;
  const row = await withUser(userId, async (tx) => {
    const [r] = await tx<CheckoutView[]>`
      select c.id, c.owner_id, c.plan_id, c.billing_interval, c.coupon_id, c.amount_minor, c.discount_minor, c.total_minor,
             c.currency, c.provider, c.provider_reference, c.status, c.expires_at, c.created_at, c.failure_reason, c.completed_at,
             p.name_ar as plan_name_ar, p.name_en as plan_name_en, null::text as coupon_code,
             i.id as invoice_id, i.number as invoice_number
      from app.billing_checkouts c
      join app.plans p on p.id = c.plan_id
      left join app.subscription_invoices i on i.owner_id = c.owner_id and i.provider = c.provider and i.provider_invoice_id = c.provider_reference
      where c.owner_id = ${userId} and ${by.id !== undefined ? tx`c.id = ${by.id}` : tx`c.provider_reference = ${by.reference!}`}`;
    return r ?? null;
  });
  if (!row) return null;
  if (row.couponId) {
    // Coupons are not readable by app_user; the code is shown back to the owner whose checkout used it.
    const [c] = await withSystem((s) => s<{ code: string }[]>`select code from app.coupons where id = ${row.couponId}`);
    row.couponCode = c?.code ?? null;
  }
  return { ...row, currency: row.currency.trim() };
}

export interface InvoiceView extends InvoiceListRow {
  planNameAr: string;
  planNameEn: string;
  provider: string | null;
  providerInvoiceId: string | null;
  ownerEmail: string;
  ownerName: string | null;
  transactionId: string | null;
}

export async function getInvoiceForOwner(userId: string, invoiceId: string): Promise<InvoiceView | null> {
  if (!isUuid(invoiceId)) return null;
  const row = await withUser(userId, async (tx) => {
    const [r] = await tx<InvoiceView[]>`
      select i.id, i.number, i.plan_id, i.billing_interval, i.amount_minor, i.discount_minor, i.currency, i.status,
             i.period_start, i.period_end, i.paid_at, i.created_at, i.provider, i.provider_invoice_id,
             p.name_ar as plan_name_ar, p.name_en as plan_name_en, pr.email as owner_email, pr.full_name as owner_name
      from app.subscription_invoices i
      join app.plans p on p.id = i.plan_id
      join app.profiles pr on pr.id = i.owner_id
      where i.id = ${invoiceId} and i.owner_id = ${userId}`;
    return r ?? null;
  });
  if (!row) return null;
  // billing_transactions is not readable by app_user; the invoice above was already checked to be the user's.
  const [txn] = await withSystem((s) => s<{ providerTransactionId: string }[]>`
    select provider_transaction_id from app.billing_transactions
    where subscription_invoice_id = ${invoiceId} and owner_id = ${userId} and status = 'succeeded' limit 1`);
  return { ...row, currency: row.currency.trim(), transactionId: txn?.providerTransactionId ?? null };
}

// ---------------------------------------------------------------------------
// Sandbox checkout (test mode): sends a signed webhook through the real pipeline.
// ---------------------------------------------------------------------------

export async function completeSandboxCheckout(userId: string, raw: unknown): Promise<{ checkoutId: string; outcome: "pay" | "fail" }> {
  const parsed = sandboxOutcomeSchema.safeParse(raw);
  if (!parsed.success) throw new AppError("validation");
  const { reference, outcome } = parsed.data;
  const provider = activeProvider();
  if (provider.name !== "sandbox" || !provider.enabled) throw new AppError("invalid_state", "sandbox disabled", { reason: "billing_unavailable" });
  await rateLimit(`sandbox:${userId}`, 30, 600);
  const checkout = await getCheckoutForOwner(userId, { reference });
  if (!checkout || checkout.provider !== "sandbox") throw new AppError("not_found");
  if (checkout.status !== "open") throw new AppError("invalid_state", "checkout closed", { reason: "checkout_closed" });
  const delivery = buildSandboxDelivery(
    {
      type: outcome === "pay" ? "payment.succeeded" : "payment.failed",
      reference,
      amountMinor: checkout.totalMinor,
      currency: checkout.currency,
    },
    sandboxSecret(),
  );
  // Same code path as /api/webhooks/billing/sandbox: signature check, webhook_events, then the state change.
  const result = await handleBillingWebhook(
    "sandbox",
    new Request("http://daftar.internal/api/webhooks/billing/sandbox", { method: "POST", headers: delivery.headers, body: delivery.rawBody }),
  );
  if (result.status !== 200) throw new AppError("unknown", `sandbox webhook returned ${result.status}`);
  return { checkoutId: checkout.id, outcome };
}

// ---------------------------------------------------------------------------
// For onboarding: the 14-day Business trial (no card), once per account.
// ---------------------------------------------------------------------------

/** Starts the trial if this owner never had a subscription. Call inside a system transaction. */
export async function startTrialIfEligible(tx: Tx, ownerId: string, now: Date = new Date()): Promise<boolean> {
  if (!isUuid(ownerId)) return false;
  const rows = await tx`insert into app.subscriptions (owner_id, plan_id, status, current_period_start, trial_ends_at)
    select ${ownerId}, ${TRIAL_PLAN}, 'trialing', ${now}, ${addDays(now, TRIAL_DAYS)}
    where not exists (select 1 from app.subscriptions where owner_id = ${ownerId})
    on conflict do nothing
    returning id`;
  return rows.length > 0;
}
