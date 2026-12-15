import { env } from "@/server/env";
import { runBillingCron } from "@/server/billing/cron";
import { safeEqual } from "@/server/billing/signature";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Billing housekeeping (trial expiry, past_due + grace, cancellations at period end, expired checkouts).
 * Vercel Cron calls it with `Authorization: Bearer <CRON_SECRET>`. 503 when CRON_SECRET is not configured,
 * 401 for a missing or wrong token. Safe to call repeatedly: it is idempotent.
 */
async function handle(request: Request): Promise<Response> {
  const secret = env().CRON_SECRET;
  if (!secret) return Response.json({ error: "cron_not_configured" }, { status: 503 });
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token || !safeEqual(token, secret)) return Response.json({ error: "unauthorized" }, { status: 401 });
  try {
    const result = await runBillingCron();
    return Response.json({ ok: true, ...result }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ ok: false, error: "billing_cron_failed" }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
