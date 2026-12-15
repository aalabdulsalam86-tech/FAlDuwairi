import "server-only";
import { headers } from "next/headers";
import { withSystem } from "@/server/db";
import { AppError } from "@/server/errors";

/**
 * Fixed-window rate limiting stored in Postgres (app.rate_limits), so it works across serverless instances
 * without another service. Returns false when the caller is over the limit.
 */
export async function hit(key: string, max: number, windowSeconds: number): Promise<boolean> {
  const [row] = await withSystem((tx) => tx<{ ok: boolean }[]>`select app.rate_limit_hit(${key.slice(0, 200)}, ${windowSeconds}, ${max}) as ok`);
  return Boolean(row?.ok);
}

export async function rateLimit(key: string, max: number, windowSeconds: number): Promise<void> {
  if (!(await hit(key, max, windowSeconds))) throw new AppError("rate_limited");
}

/** Best-effort client IP (first X-Forwarded-For hop set by the hosting proxy). */
export async function clientIp(): Promise<string> {
  const h = await headers();
  return (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "unknown").trim().slice(0, 64);
}
