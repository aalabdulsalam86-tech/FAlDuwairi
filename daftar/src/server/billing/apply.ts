import "server-only";
import type { Tx } from "@/server/db";
import { paidPeriod, type SubscriptionRow } from "./logic";
import type { BillingInterval } from "./types";

/**
 * Database side of billing state changes. Callers run these inside ONE transaction (withSystem), right
 * after a verified webhook was recorded in app.webhook_events, so a payment either fully applies
 * (transaction + invoice + subscription + coupon redemption + checkout status) or not at all.
 */

export interface CheckoutRow {
  id: string;
  ownerId: string;
  planId: string;
  billingInterval: BillingInterval;
  couponId: string | null;
  amountMinor: number;
  discountMinor: number;
  totalMinor: number;
  currency: string;
  provider: string;
  providerReference: string;
  status: "open" | "paid" | "failed" | "expired" | "canceled";
  expiresAt: Date;
  createdAt: Date;
}

export const CHECKOUT_COLUMNS = `id, owner_id, plan_id, billing_interval, coupon_id, amount_minor, discount_minor, total_minor,
  currency, provider, provider_reference, status, expires_at, created_at`;

export const SUBSCRIPTION_COLUMNS = `id, owner_id, plan_id, status, billing_interval, current_period_start, current_period_end,
  trial_ends_at, grace_until, cancel_at_period_end, canceled_at, coupon_id, provider, scheduled_plan_id, scheduled_interval`;

/** A webhook that is authentic but cannot be applied (unknown checkout, amount mismatch...). */
export class BillingRejection extends Error {
  constructor(public readonly code: string) {
    super(code);
    this.name = "BillingRejection";
  }
}

export async function lockCheckout(tx: Tx, provider: string, reference: string): Promise<CheckoutRow | null> {
  const [row] = await tx.unsafe<CheckoutRow[]>(
    `select ${CHECKOUT_COLUMNS} from app.billing_checkouts where provider = $1 and provider_reference = $2 for update`,
    [provider, reference],
  );
  return row ?? null;
}

export async function lockCurrentSubscription(tx: Tx, ownerId: string): Promise<SubscriptionRow | null> {
  const [row] = await tx.unsafe<SubscriptionRow[]>(
    `select ${SUBSCRIPTION_COLUMNS} from app.subscriptions
     where owner_id = $1 and status in ('trialing', 'active', 'past_due') for update`,
    [ownerId],
  );
  return row ?? null;
}

export async function systemAudit(
  tx: Tx,
  action: string,
  entityType: string | null,
  entityId: string | null,
  data: Record<string, unknown>,
  opts: { actorId?: string | null; businessId?: string | null } = {},
): Promise<void> {
  await tx`insert into app.audit_logs (business_id, actor_id, action, entity_type, entity_id, data)
    values (${opts.businessId ?? null}, ${opts.actorId ?? null}, ${action}, ${entityType}, ${entityId}, ${tx.json(data as never)})`;
}

/**
 * Applies a confirmed payment for a checkout: activates or renews the owner's subscription, issues a
 * numbered paid invoice, records the transaction and redeems the coupon. Idempotent per checkout.
 */
export async function applyPaidCheckout(
  tx: Tx,
  checkout: CheckoutRow,
  payment: { transactionId: string; amountMinor: number; currency: string; raw: Record<string, unknown> | null },
  now: Date = new Date(),
): Promise<{ subscriptionId: string; invoiceId: string; invoiceNumber: string }> {
  const current = await lockCurrentSubscription(tx, checkout.ownerId);
  const period = paidPeriod(current, checkout.planId, checkout.billingInterval, now);
  const renewal = period.start.getTime() > now.getTime();

  let subscriptionId: string;
  if (current) {
    subscriptionId = current.id;
    await tx`update app.subscriptions set
        plan_id = ${checkout.planId}, status = 'active', billing_interval = ${checkout.billingInterval},
        current_period_start = ${renewal ? current.currentPeriodStart : period.start},
        current_period_end = ${period.end}, grace_until = ${period.graceUntil},
        cancel_at_period_end = false, canceled_at = null, scheduled_plan_id = null, scheduled_interval = null,
        provider = ${checkout.provider}, coupon_id = coalesce(${checkout.couponId}::uuid, coupon_id)
      where id = ${current.id}`;
  } else {
    const [row] = await tx<{ id: string }[]>`
      insert into app.subscriptions (owner_id, plan_id, status, billing_interval, current_period_start, current_period_end,
        grace_until, provider, coupon_id)
      values (${checkout.ownerId}, ${checkout.planId}, 'active', ${checkout.billingInterval}, ${period.start}, ${period.end},
        ${period.graceUntil}, ${checkout.provider}, ${checkout.couponId})
      returning id`;
    subscriptionId = row!.id;
  }

  const [invoice] = await tx<{ id: string; number: string }[]>`
    insert into app.subscription_invoices (number, owner_id, subscription_id, plan_id, billing_interval, amount_minor,
      discount_minor, currency, status, period_start, period_end, provider, provider_invoice_id, paid_at)
    values (
      'DFT-' || to_char(now() at time zone 'Asia/Kuwait', 'YYYY') || '-' || lpad(nextval('app.subscription_invoice_number_seq')::text, 6, '0'),
      ${checkout.ownerId}, ${subscriptionId}, ${checkout.planId}, ${checkout.billingInterval}, ${checkout.amountMinor},
      ${checkout.discountMinor}, ${checkout.currency}, 'paid', ${period.start}, ${period.end}, ${checkout.provider},
      ${checkout.providerReference}, ${now})
    returning id, number`;

  await tx`insert into app.billing_transactions (owner_id, subscription_invoice_id, provider, provider_transaction_id,
      amount_minor, currency, status, raw)
    values (${checkout.ownerId}, ${invoice!.id}, ${checkout.provider}, ${payment.transactionId}, ${payment.amountMinor},
      ${payment.currency}, 'succeeded', ${payment.raw ? tx.json(payment.raw as never) : null})
    on conflict (provider, provider_transaction_id) do nothing`;

  if (checkout.couponId) {
    const redeemed = await tx`insert into app.coupon_redemptions (coupon_id, owner_id, subscription_id)
      values (${checkout.couponId}, ${checkout.ownerId}, ${subscriptionId})
      on conflict (coupon_id, owner_id) do nothing returning id`;
    if (redeemed.length > 0) await tx`update app.coupons set redeemed_count = redeemed_count + 1 where id = ${checkout.couponId}`;
  }

  await tx`update app.billing_checkouts set status = 'paid', completed_at = ${now}, failure_reason = null where id = ${checkout.id}`;
  await systemAudit(tx, "billing.payment_succeeded", "subscription", subscriptionId, {
    ownerId: checkout.ownerId,
    planId: checkout.planId,
    interval: checkout.billingInterval,
    totalMinor: checkout.totalMinor,
    currency: checkout.currency,
    provider: checkout.provider,
    invoice: invoice!.number,
    periodEnd: period.end.toISOString(),
  });
  return { subscriptionId, invoiceId: invoice!.id, invoiceNumber: invoice!.number };
}
