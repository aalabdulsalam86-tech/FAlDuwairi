import { handleBillingWebhook } from "@/server/billing/webhook";

/**
 * Daftar subscription billing webhooks (System A). Signature verified first (401 on failure), each event
 * stored once in app.webhook_events (duplicates: 200, no changes), state applied in the same transaction.
 */
export async function POST(request: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  const outcome = await handleBillingWebhook(provider, request);
  return Response.json(outcome.body, { status: outcome.status, headers: { "Cache-Control": "no-store" } });
}
