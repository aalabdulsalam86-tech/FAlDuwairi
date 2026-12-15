import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import { env } from "@/server/env";
import { SIGNATURE_HEADER, signatureHeader, verifySignature } from "./signature";
import {
  BillingProviderUnavailableError,
  WebhookSignatureError,
  type BillingEventType,
  type BillingProvider,
  type CreateCheckoutInput,
  type CreateCheckoutResult,
  type NormalizedBillingEvent,
  type WebhookRequest,
} from "./types";

/**
 * Sandbox provider (BILLING_PROVIDER=sandbox, the default). No money moves: the "hosted page" is
 * /billing/sandbox/checkout, clearly labelled as test mode, whose Pay / Fail buttons send a signed webhook
 * through the same verification and processing code as a real provider.
 *
 * Refused when NODE_ENV=production unless BILLING_SANDBOX_ALLOWED=true (a staging deployment), so a
 * production site can never hand out paid plans for a click.
 */

const eventSchema = z.object({
  id: z.string().min(8).max(100),
  type: z.string().max(60),
  created: z.number().int().positive(),
  data: z.object({
    reference: z.string().max(120).nullable().optional(),
    transactionId: z.string().max(120).nullable().optional(),
    amountMinor: z.number().int().nonnegative().nullable().optional(),
    currency: z.string().length(3).nullable().optional(),
  }),
});
export type SandboxEvent = z.infer<typeof eventSchema>;

const KNOWN_TYPES: readonly BillingEventType[] = ["payment.succeeded", "payment.failed", "payment.refunded", "subscription.canceled"];

export function sandboxAllowed(): boolean {
  return process.env.NODE_ENV !== "production" || process.env.BILLING_SANDBOX_ALLOWED === "true";
}

function secret(): string {
  const s = env().BILLING_WEBHOOK_SECRET;
  if (!s) throw new BillingProviderUnavailableError("sandbox", "not_configured");
  return s;
}

/** Parses and normalizes a verified sandbox payload (exported for tests). */
export function normalizeSandboxEvent(rawBody: string): NormalizedBillingEvent {
  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    throw new WebhookSignatureError("invalid_json");
  }
  const parsed = eventSchema.safeParse(json);
  if (!parsed.success) throw new WebhookSignatureError("invalid_payload");
  const e = parsed.data;
  const type = (KNOWN_TYPES as readonly string[]).includes(e.type) ? (e.type as BillingEventType) : "unknown";
  return {
    eventId: e.id,
    type,
    providerReference: e.data.reference ?? null,
    transactionId: e.data.transactionId ?? null,
    amountMinor: e.data.amountMinor ?? null,
    currency: e.data.currency ?? null,
    raw: json as Record<string, unknown>,
  };
}

/** Verifies a sandbox delivery with an explicit secret and clock (exported for tests). */
export function verifySandboxDelivery(request: WebhookRequest, webhookSecret: string, now: Date = new Date()): NormalizedBillingEvent {
  const check = verifySignature(webhookSecret, request.rawBody, request.headers.get(SIGNATURE_HEADER), now);
  if (check !== "ok") throw new WebhookSignatureError(check);
  return normalizeSandboxEvent(request.rawBody);
}

/** Builds and signs a sandbox delivery, as a provider would send it. */
export function buildSandboxDelivery(
  input: { type: BillingEventType; reference: string; amountMinor: number; currency: string },
  webhookSecret: string,
  now: Date = new Date(),
): { rawBody: string; headers: Headers } {
  const event: SandboxEvent = {
    id: `evt_sbx_${randomUUID()}`,
    type: input.type,
    created: Math.floor(now.getTime() / 1000),
    data: {
      reference: input.reference,
      transactionId: `txn_sbx_${randomUUID()}`,
      amountMinor: input.amountMinor,
      currency: input.currency,
    },
  };
  const rawBody = JSON.stringify(event);
  const headers = new Headers({ "content-type": "application/json", [SIGNATURE_HEADER]: signatureHeader(webhookSecret, rawBody, now) });
  return { rawBody, headers };
}

export function sandboxSecret(): string {
  return secret();
}

export const sandboxProvider: BillingProvider = {
  name: "sandbox",
  get enabled() {
    return sandboxAllowed() && Boolean(env().BILLING_WEBHOOK_SECRET);
  },
  async createCheckout(input: CreateCheckoutInput): Promise<CreateCheckoutResult> {
    if (!sandboxAllowed()) throw new BillingProviderUnavailableError("sandbox", "disabled_in_production");
    secret();
    void input;
    const providerReference = `sbx_${randomBytes(16).toString("hex")}`;
    return { providerReference, checkoutUrl: `/billing/sandbox/checkout?ref=${providerReference}` };
  },
  async verifyWebhook(request: WebhookRequest): Promise<NormalizedBillingEvent> {
    if (!sandboxAllowed()) throw new BillingProviderUnavailableError("sandbox", "disabled_in_production");
    return verifySandboxDelivery(request, secret());
  },
};
