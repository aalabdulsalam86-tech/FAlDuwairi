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
 * MyFatoorah adapter: UNVERIFIED SCAFFOLD. It is NOT integrated.
 *
 * MyFatoorah's API documentation could not be reached from the environment this was written in, so no
 * endpoint, field name or signature scheme below has been checked. Until a developer completes the TODOs
 * against the official documentation (and tests in MyFatoorah's test environment), every call throws
 * BillingProviderUnavailableError("myfatoorah", ...), and checkout shows "online payment unavailable".
 *
 * TODO before going live (verify each item in the official MyFatoorah docs, do not guess):
 *  1. Endpoint and request body for creating a hosted payment (invoice/payment link) in KWD, including how
 *     amounts are expressed (decimal KD vs minor units: convert with toDecimalString, never floats),
 *     the customer reference field (use our providerReference), and the callback/error URLs.
 *  2. Authentication header for MYFATOORAH_API_KEY and the test vs live base URL (MYFATOORAH_BASE_URL).
 *  3. Webhook signature: header name, signing algorithm, which fields are concatenated and in what order,
 *     the secret used (it is NOT the API key in some setups), and replay protection (timestamp?).
 *     Compare with crypto.timingSafeEqual on equal-length buffers.
 *  4. Event types and their mapping to payment.succeeded / payment.failed / payment.refunded, plus the
 *     unique event id to store in app.webhook_events (provider, event_id).
 *  5. That the webhook amount and currency can be read and matched against app.billing_checkouts.total_minor.
 *  6. Recurring/auto-renew support (if used): how a saved-card renewal is reported. Card data must never
 *     reach Daftar; payment pages stay hosted by MyFatoorah.
 *  7. Optionally, a server-to-server "get payment status" call to double-check a webhook before applying it.
 * Then set INTEGRATION_VERIFIED = true in the same change that implements and tests the calls.
 */
const INTEGRATION_VERIFIED = false;

function unavailable(): BillingProviderUnavailableError {
  return new BillingProviderUnavailableError("myfatoorah", env().MYFATOORAH_API_KEY ? "not_verified" : "not_configured");
}

export const myFatoorahProvider: BillingProvider = {
  name: "myfatoorah",
  get enabled() {
    return INTEGRATION_VERIFIED && Boolean(env().MYFATOORAH_API_KEY);
  },
  async createCheckout(input: CreateCheckoutInput): Promise<CreateCheckoutResult> {
    void input;
    // TODO(myfatoorah): implement items 1–2 above, then remove this throw.
    throw unavailable();
  },
  async verifyWebhook(request: WebhookRequest): Promise<NormalizedBillingEvent> {
    void request;
    // TODO(myfatoorah): implement items 3–5 above, then remove this throw.
    throw unavailable();
  },
};
