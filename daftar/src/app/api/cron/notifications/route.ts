import { createHash, timingSafeEqual } from "node:crypto";
import { env } from "@/server/env";
import { recordCronRun } from "@/server/cron-runs";
import { runNotificationsCron } from "@/server/services/notifications";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

function sameSecret(given: string, expected: string): boolean {
  // Hash both so the comparison is constant-time whatever the lengths.
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

/**
 * Generates in-app notifications for every business (due tomorrow, overdue, unpaid, low stock, subscription)
 * and sends email copies to members who opted in. Idempotent: each notification has a dedupe key, so re-runs
 * create nothing new. Requires `Authorization: Bearer ${CRON_SECRET}`; disabled (503) when it is not set.
 */
export async function GET(request: Request) {
  const secret = env().CRON_SECRET;
  if (!secret) return Response.json({ error: "cron_not_configured" }, { status: 503 });
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice("Bearer ".length) : "";
  if (!token || !sameSecret(token, secret)) return Response.json({ error: "unauthorized" }, { status: 401 });

  const result = await recordCronRun("notifications", () => runNotificationsCron());
  return Response.json({ ok: true, ...result }, { headers: { "Cache-Control": "no-store" } });
}
