import type { Instrumentation } from "next";

export function register(): void {
  // Nothing to initialise: error reporting is a plain HTTP call made only when SENTRY_DSN is set.
}

/** Server errors (pages, route handlers, server actions, proxy) go to the Sentry-compatible endpoint, scrubbed. */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (!process.env.SENTRY_DSN) return;
  const { reportError } = await import("@/lib/monitoring");
  const digest = typeof error === "object" && error !== null && "digest" in error ? String(error.digest) : undefined;
  await reportError(error, { method: request.method, routePath: context.routePath, routeType: context.routeType, digest });
};
