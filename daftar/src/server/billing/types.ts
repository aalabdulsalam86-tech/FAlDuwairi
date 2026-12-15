import "server-only";

/**
 * Daftar subscription billing (System A: Daftar charging merchants for their plan).
 * Completely separate from System B (merchants recording their own customers' payments in app.payments).
 *
 * Every provider adapter implements BillingProvider. Card data never reaches Daftar: checkout happens on
 * the provider's hosted page, and billing state changes ONLY from a verified webhook, never from a redirect.
 */

export type BillingProviderName = "sandbox" | "myfatoorah" | "tap";
export const BILLING_PROVIDER_NAMES: readonly BillingProviderName[] = ["sandbox", "myfatoorah", "tap"];

export type BillingInterval = "month" | "year";

export interface CreateCheckoutInput {
  ownerId: string;
  planId: string;
  interval: BillingInterval;
  couponCode: string | null;
  /** Amount to charge, in minor units (fils), already discounted. Computed on the server from app.plans. */
  amountMinor: number;
  currency: string;
  successUrl: string;
  cancelUrl: string;
  /** Stable per attempt; providers that support it must not create two payments for the same key. */
  idempotencyKey: string;
}

export interface CreateCheckoutResult {
  checkoutUrl: string;
  providerReference: string;
}

export type BillingEventType =
  | "payment.succeeded"
  | "payment.failed"
  | "payment.refunded"
  | "subscription.canceled"
  | "unknown";

export interface NormalizedBillingEvent {
  /** Provider's unique event id; duplicates of the same id are ignored. */
  eventId: string;
  type: BillingEventType;
  /** Our checkout reference (provider_reference of app.billing_checkouts), when the event is about one. */
  providerReference: string | null;
  /** Provider's payment/transaction id. */
  transactionId: string | null;
  amountMinor: number | null;
  currency: string | null;
  /** The original payload, stored in app.webhook_events. Must not contain card data (providers never send it). */
  raw: Record<string, unknown>;
}

export interface WebhookRequest {
  rawBody: string;
  headers: Headers;
}

export interface BillingProvider {
  readonly name: BillingProviderName;
  /** False when the adapter must not be used (not configured or not verified against the provider's docs). */
  readonly enabled: boolean;
  createCheckout(input: CreateCheckoutInput): Promise<CreateCheckoutResult>;
  /** Throws WebhookSignatureError when the request is not authentic. */
  verifyWebhook(request: WebhookRequest): Promise<NormalizedBillingEvent>;
}

export class WebhookSignatureError extends Error {
  constructor(public readonly reason: string) {
    super(`webhook signature rejected: ${reason}`);
    this.name = "WebhookSignatureError";
  }
}

/** The provider cannot be used: missing configuration, or the integration has not been verified yet. */
export class BillingProviderUnavailableError extends Error {
  constructor(
    public readonly provider: BillingProviderName,
    public readonly reason: "not_configured" | "not_verified" | "disabled_in_production",
  ) {
    super(`billing provider ${provider} unavailable: ${reason}`);
    this.name = "BillingProviderUnavailableError";
  }
}
