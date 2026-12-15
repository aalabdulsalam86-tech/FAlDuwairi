import "server-only";
import { pgMessage, withSystem, type Tx } from "@/server/db";
import { applyPaidCheckout, BillingRejection, lockCheckout, lockCurrentSubscription, systemAudit } from "./apply";
import { isProviderName, providerByName } from "./index";
import { BillingProviderUnavailableError, WebhookSignatureError, type BillingProviderName, type NormalizedBillingEvent } from "./types";

/**
 * Billing webhook pipeline, shared by /api/webhooks/billing/[provider] and the sandbox checkout page:
 *   1. verify the signature (401 when it fails; nothing is stored),
 *   2. record the event in app.webhook_events, unique (provider, event_id): a duplicate delivery hits the
 *      conflict, changes nothing and is acknowledged with 200,
 *   3. apply the state change in the SAME transaction (savepoint), then mark the event processed.
 * Unknown event types are stored as "ignored" and acknowledged. Nothing here trusts a browser redirect.
 */

const MAX_BODY_BYTES = 64 * 1024;

export interface WebhookOutcome {
  status: number;
  body: { received: boolean; duplicate?: boolean; result?: "processed" | "ignored" | "rejected"; error?: string };
}

type ApplyResult = { status: "processed" | "ignored"; note?: string };

export async function handleBillingWebhook(providerName: string, request: Request): Promise<WebhookOutcome> {
  if (!isProviderName(providerName)) return { status: 404, body: { received: false, error: "unknown_provider" } };
  const length = Number(request.headers.get("content-length") ?? "0");
  if (length > MAX_BODY_BYTES) return { status: 413, body: { received: false, error: "too_large" } };
  const rawBody = await request.text();
  if (Buffer.byteLength(rawBody, "utf8") > MAX_BODY_BYTES) return { status: 413, body: { received: false, error: "too_large" } };

  const provider = providerByName(providerName);
  let event: NormalizedBillingEvent;
  try {
    event = await provider.verifyWebhook({ rawBody, headers: request.headers });
  } catch (error) {
    if (error instanceof WebhookSignatureError) return { status: 401, body: { received: false, error: "invalid_signature" } };
    if (error instanceof BillingProviderUnavailableError) return { status: 503, body: { received: false, error: "provider_unavailable" } };
    throw error;
  }
  return processVerifiedEvent(provider.name, event);
}

/** Steps 2–3 for an event whose signature has already been verified. */
export async function processVerifiedEvent(provider: BillingProviderName, event: NormalizedBillingEvent): Promise<WebhookOutcome> {
  return withSystem(async (tx) => {
    // A failed earlier attempt may be retried by the provider; processed/ignored events never run twice.
    const [row] = await tx<{ id: string }[]>`
      insert into app.webhook_events as w (provider, event_id, event_type, payload, status, attempts)
      values (${provider}, ${event.eventId}, ${event.type}, ${tx.json(event.raw as never)}, 'received', 1)
      on conflict (provider, event_id) do update set attempts = w.attempts + 1, status = 'received', error = null
        where w.status = 'failed'
      returning id`;
    if (!row) return { status: 200, body: { received: true, duplicate: true } };

    let result: ApplyResult;
    try {
      result = (await tx.savepoint((sp) => applyEvent(sp, provider, event))) as ApplyResult;
    } catch (error) {
      const rejected = error instanceof BillingRejection;
      const code = rejected ? error.code : "processing_error";
      await tx`update app.webhook_events set status = 'failed', error = ${code}, processed_at = now() where id = ${row.id}`;
      if (rejected) return { status: 200, body: { received: true, result: "rejected", error: code } };
      // Log identifiers only (never the payload or secrets). 500 lets the provider retry.
      console.error("[daftar] billing webhook failed", { provider, eventId: event.eventId, type: event.type, error: pgMessage(error) });
      return { status: 500, body: { received: true, error: "processing_error" } };
    }
    await tx`update app.webhook_events set status = ${result.status}, error = ${result.note ?? null}, processed_at = now()
      where id = ${row.id}`;
    return { status: 200, body: { received: true, result: result.status } };
  });
}

async function applyEvent(tx: Tx, provider: BillingProviderName, event: NormalizedBillingEvent): Promise<ApplyResult> {
  if (event.type === "unknown") return { status: "ignored", note: "unknown_type" };
  if (!event.providerReference) throw new BillingRejection("missing_reference");
  const checkout = await lockCheckout(tx, provider, event.providerReference);
  if (!checkout) throw new BillingRejection("unknown_reference");

  switch (event.type) {
    case "payment.succeeded": {
      if (checkout.status === "paid") return { status: "ignored", note: "already_paid" };
      if (event.amountMinor !== checkout.totalMinor || (event.currency ?? "").toUpperCase() !== checkout.currency.trim()) {
        throw new BillingRejection("amount_mismatch");
      }
      // A payment that arrives after the checkout expired or failed is still money received: apply it.
      await applyPaidCheckout(tx, checkout, {
        transactionId: event.transactionId ?? `${event.providerReference}:payment`,
        amountMinor: event.amountMinor,
        currency: checkout.currency.trim(),
        raw: event.raw,
      });
      return { status: "processed" };
    }
    case "payment.failed": {
      if (event.transactionId) {
        await tx`insert into app.billing_transactions (owner_id, provider, provider_transaction_id, amount_minor, currency, status, raw)
          values (${checkout.ownerId}, ${provider}, ${event.transactionId}, ${event.amountMinor ?? checkout.totalMinor},
            ${checkout.currency}, 'failed', ${tx.json(event.raw as never)})
          on conflict (provider, provider_transaction_id) do nothing`;
      }
      if (checkout.status !== "open") return { status: "ignored", note: `checkout_${checkout.status}` };
      await tx`update app.billing_checkouts set status = 'failed', failure_reason = 'declined', completed_at = now()
        where id = ${checkout.id}`;
      await systemAudit(tx, "billing.payment_failed", "billing_checkout", checkout.id, { ownerId: checkout.ownerId, planId: checkout.planId, provider });
      return { status: "processed" };
    }
    case "payment.refunded": {
      const txnId = `${event.transactionId ?? event.providerReference}:refund`;
      const [invoice] = await tx<{ id: string }[]>`select id from app.subscription_invoices
        where provider = ${provider} and provider_invoice_id = ${checkout.providerReference}`;
      await tx`insert into app.billing_transactions (owner_id, subscription_invoice_id, provider, provider_transaction_id, amount_minor,
          currency, status, raw)
        values (${checkout.ownerId}, ${invoice?.id ?? null}, ${provider}, ${txnId}, ${event.amountMinor ?? checkout.totalMinor},
          ${checkout.currency}, 'refunded', ${tx.json(event.raw as never)})
        on conflict (provider, provider_transaction_id) do nothing`;
      // The subscription is not changed automatically: an admin decides (e.g. comp or let it lapse).
      await systemAudit(tx, "billing.payment_refunded", "billing_checkout", checkout.id, { ownerId: checkout.ownerId, provider });
      return { status: "processed" };
    }
    case "subscription.canceled": {
      const sub = await lockCurrentSubscription(tx, checkout.ownerId);
      if (!sub || sub.status !== "active") return { status: "ignored", note: "no_active_subscription" };
      await tx`update app.subscriptions set cancel_at_period_end = true, canceled_at = coalesce(canceled_at, now()) where id = ${sub.id}`;
      await systemAudit(tx, "billing.canceled_by_provider", "subscription", sub.id, { ownerId: checkout.ownerId, provider });
      return { status: "processed" };
    }
  }
}
