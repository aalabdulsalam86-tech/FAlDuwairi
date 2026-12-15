import "server-only";
import { env } from "@/server/env";
import {
  BillingProviderUnavailableError,
  type BillingProvider,
  type CreateCheckoutInput,
  type CreateCheckoutResult,
  type NormalizedBillingEvent,
  type WebhookRequest,
} from "./types";

/**
 * Tap Payments adapter: UNVERIFIED SCAFFOLD. It is NOT integrated.
 *
 * Tap's API documentation could not be reached from the environment this was written in, so nothing here
 * has been checked against it. Until the TODOs are completed against the official documentation (and
 * tested with Tap test keys), every call throws BillingProviderUnavailableError("tap", ...).
 *
 * TODO before going live (verify each item in the official Tap docs, do not guess):
 *  1. Endpoint and body for creating a charge with a hosted payment page (redirect URL), amount format
 *     for KWD (3 decimals; convert from minor units with toDecimalString, never floats), currency,
 *     our reference (providerReference) and the post/redirect URLs.
 *  2. Authentication with TAP_SECRET_KEY (test vs live keys) and an idempotency mechanism for retries.
 *  3. Webhook authenticity: the signature header, which fields are hashed and in what order, the algorithm
 *     and key, and how to reject replays. Compare with crypto.timingSafeEqual.
 *  4. Charge statuses that mean captured / failed / refunded, mapped to payment.succeeded / payment.failed
 *     / payment.refunded, and the unique id to store as webhook_events.event_id.
 *  5. Reading amount + currency from the webhook to match app.billing_checkouts.total_minor exactly.
 *  6. Saved cards / recurring (if used) stay tokenized at Tap; Daftar never stores card data.
 *  7. Optionally, re-fetch the charge server-to-server before applying a webhook.
 * Then set INTEGRATION_VERIFIED = true in the same change that implements and tests the calls.
 */
const INTEGRATION_VERIFIED = false;

function unavailable(): BillingProviderUnavailableError {
  return new BillingProviderUnavailableError("tap", env().TAP_SECRET_KEY ? "not_verified" : "not_configured");
}

export const tapProvider: BillingProvider = {
  name: "tap",
  get enabled() {
    return INTEGRATION_VERIFIED && Boolean(env().TAP_SECRET_KEY);
  },
  async createCheckout(input: CreateCheckoutInput): Promise<CreateCheckoutResult> {
    void input;
    // TODO(tap): implement items 1–2 above, then remove this throw.
    throw unavailable();
  },
  async verifyWebhook(request: WebhookRequest): Promise<NormalizedBillingEvent> {
    void request;
    // TODO(tap): implement items 3–5 above, then remove this throw.
    throw unavailable();
  },
};
