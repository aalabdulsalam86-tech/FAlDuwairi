"use client";

import { useTranslations } from "next-intl";

type Failure = { ok: false; error: string; details?: Record<string, unknown>; fieldErrors?: Record<string, string> };

/** Maps action failures to text: admin-specific reasons first, then the shared error codes. */
export function useAdminErrors() {
  const ta = useTranslations("admin");
  const te = useTranslations("errors");
  const field = (key: string | undefined | null): string | null => {
    if (!key) return null;
    if (te.has(key as never)) return te(key as never);
    return ta.has(key as never) ? ta(key as never) : te("validation");
  };
  const failure = (res: Failure): string => {
    const reason = typeof res.details?.reason === "string" ? `errors.${res.details.reason}` : null;
    if (reason && ta.has(reason as never)) return ta(reason as never);
    return te.has(res.error as never) ? te(res.error as never) : te("unknown");
  };
  return { field, failure, network: () => te("network") };
}
