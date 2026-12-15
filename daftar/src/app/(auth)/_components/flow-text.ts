"use client";

import { useTranslations } from "next-intl";

/**
 * Translates action results of the auth, onboarding and settings flows.
 * error(code): `auth.errors.<code>` → `errors.<code>` → errors.unknown.
 * field(key):  `settings.fieldErrors` → `onboarding.fieldErrors` → `auth.fieldErrors` → `errors` → errors.validation.
 */
export function useFlowText() {
  const te = useTranslations("errors");
  const ta = useTranslations("auth");
  const to = useTranslations("onboarding");
  const tsg = useTranslations("settings");

  const error = (code: string | null | undefined): string | null => {
    if (!code) return null;
    if (ta.has(`errors.${code}` as never)) return ta(`errors.${code}` as never);
    if (te.has(code as never)) return te(code as never);
    return te("unknown");
  };

  const field = (key: string | null | undefined): string | null => {
    if (!key) return null;
    if (tsg.has(`fieldErrors.${key}` as never)) return tsg(`fieldErrors.${key}` as never);
    if (to.has(`fieldErrors.${key}` as never)) return to(`fieldErrors.${key}` as never);
    if (ta.has(`fieldErrors.${key}` as never)) return ta(`fieldErrors.${key}` as never);
    if (te.has(key as never)) return te(key as never);
    return te("validation");
  };

  return { error, field };
}

/** Flattens Zod issues ({ path: messageKey }) like the server does, for instant client-side checks. */
export function issuesToFieldErrors(issues: readonly { path: PropertyKey[]; message: string }[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of issues) {
    const key = issue.path.map(String).join(".");
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

/** Moves focus to the first field with an error (by id), so keyboard and screen-reader users land on it. */
export function focusFirstError(errors: Record<string, string>, idFor: (key: string) => string = (k) => k.replace(/\./g, "-")): void {
  const first = Object.keys(errors)[0];
  if (!first) return;
  requestAnimationFrame(() => document.getElementById(idFor(first))?.focus());
}
