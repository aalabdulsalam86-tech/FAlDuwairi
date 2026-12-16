/**
 * Minimal Sentry-compatible error reporting (envelope endpoint), without the SDK.
 * Works with Sentry and with compatible backends (GlitchTip, self-hosted Sentry) through SENTRY_DSN.
 * Privacy: sends the route template (not the URL), the HTTP method, the error type and a scrubbed message;
 * never headers, cookies, query strings, bodies or user ids.
 */

export interface ParsedDsn {
  envelopeUrl: string;
  publicKey: string;
  dsn: string;
}

export function parseDsn(dsn: string | undefined | null): ParsedDsn | null {
  if (!dsn) return null;
  try {
    const url = new URL(dsn);
    const projectId = url.pathname.split("/").filter(Boolean).pop();
    if (!url.username || !projectId || !/^\d+$/.test(projectId) || !/^https?:$/.test(url.protocol)) return null;
    const prefix = url.pathname.slice(0, url.pathname.lastIndexOf("/"));
    return {
      envelopeUrl: `${url.protocol}//${url.host}${prefix}/api/${projectId}/envelope/`,
      publicKey: url.username,
      dsn,
    };
  } catch {
    return null;
  }
}

const EMAIL = /[^\s@"'<>]+@[^\s@"'<>]+\.[^\s@"'<>]+/g;
const LONG_NUMBER = /\+?\d[\d\s-]{6,}\d/g;
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const TOKEN = /\b[A-Za-z0-9_-]{32,}\b/g;

/** Removes things that can identify people or grant access: emails, phone-like numbers, ids, tokens. */
export function scrub(text: string): string {
  return text.replace(EMAIL, "[email]").replace(UUID, "[id]").replace(TOKEN, "[token]").replace(LONG_NUMBER, "[number]").slice(0, 1000);
}

export interface ErrorContext {
  method?: string;
  routePath?: string;
  routeType?: string;
  digest?: string;
}

export function buildEnvelope(
  error: unknown,
  ctx: ErrorContext,
  opts: { dsn: string; environment: string; release?: string; now?: Date; eventId?: string },
): string {
  const now = opts.now ?? new Date();
  const eventId = opts.eventId ?? crypto.randomUUID().replace(/-/g, "");
  const err = error instanceof Error ? error : new Error(typeof error === "string" ? error : "Non-error thrown");
  const frames = (err.stack ?? "")
    .split("\n")
    .slice(1, 30)
    .map((line) => line.trim().replace(/^at\s+/, ""))
    .filter(Boolean)
    .reverse()
    .map((line) => ({ function: scrub(line).slice(0, 200) }));
  const event = {
    event_id: eventId,
    timestamp: now.toISOString(),
    platform: "node",
    level: "error",
    environment: opts.environment,
    ...(opts.release ? { release: opts.release } : {}),
    transaction: ctx.routePath,
    tags: { route_type: ctx.routeType ?? "unknown", ...(ctx.digest ? { digest: ctx.digest } : {}) },
    request: ctx.method ? { method: ctx.method } : undefined,
    exception: {
      values: [{ type: err.name || "Error", value: scrub(err.message || ""), ...(frames.length ? { stacktrace: { frames } } : {}) }],
    },
  };
  const header = { event_id: eventId, sent_at: now.toISOString(), dsn: opts.dsn };
  return `${JSON.stringify(header)}\n${JSON.stringify({ type: "event" })}\n${JSON.stringify(event)}\n`;
}

/** Sends one error report. Never throws and gives up after 3 seconds. */
/** Sends one envelope; returns the HTTP status (used by reportError and by scripts/check-integrations.ts). */
export async function sendEnvelope(parsed: ParsedDsn, body: string, timeoutMs = 3000): Promise<number> {
  const response = await fetch(parsed.envelopeUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-sentry-envelope",
      "X-Sentry-Auth": `Sentry sentry_version=7, sentry_key=${parsed.publicKey}, sentry_client=daftar/1.0`,
    },
    body,
    signal: AbortSignal.timeout(timeoutMs),
  });
  return response.status;
}

export async function reportError(error: unknown, ctx: ErrorContext): Promise<void> {
  const parsed = parseDsn(process.env.SENTRY_DSN);
  if (!parsed) return;
  try {
    const body = buildEnvelope(error, ctx, {
      dsn: parsed.dsn,
      environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? "development",
      release: process.env.VERCEL_GIT_COMMIT_SHA,
    });
    await sendEnvelope(parsed, body);
  } catch {
    // Reporting must never break a request.
  }
}
