import { createHash, timingSafeEqual } from "node:crypto";
import { env } from "@/server/env";
import { recordCronRun } from "@/server/cron-runs";
import { runDueRecurringExpenses } from "@/server/services/expenses";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function sameSecret(given: string, expected: string): boolean {
  // Hash both so the comparison is constant-time whatever the lengths.
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

/**
 * Creates due recurring expenses for every business (idempotent; safe to call more than once a day).
 * Requires `Authorization: Bearer ${CRON_SECRET}`; disabled (503) when CRON_SECRET is not configured.
 */
export async function GET(request: Request) {
  const secret = env().CRON_SECRET;
  if (!secret) return Response.json({ error: "cron_not_configured" }, { status: 503 });
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice("Bearer ".length) : "";
  if (!token || !sameSecret(token, secret)) return Response.json({ error: "unauthorized" }, { status: 401 });

  const result = await recordCronRun("recurring_expenses", () => runDueRecurringExpenses());
  return Response.json({ ok: true, ...result }, { headers: { "Cache-Control": "no-store" } });
}
