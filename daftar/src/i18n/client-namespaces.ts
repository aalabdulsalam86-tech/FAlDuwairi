// Which message namespaces each area sends to the browser (used by src/i18n/client-messages.tsx and a unit test).

/**
 * Messages that client components anywhere may need: the shell, marketing components, public customer pages
 * and error boundaries. Every page sends these to the browser.
 */
export const BASE_CLIENT_MESSAGES = ["common", "errors", "nav", "statuses", "publicPages"] as const;

/** Sign-in pages and the onboarding wizard: flow-text also reads settings and onboarding field errors. */
const AUTH_FLOW = ["auth", "settings.fieldErrors", "onboarding.fieldErrors"] as const;

/**
 * What each area adds to the base set (tests/unit/client-messages.test.ts checks its client components against
 * this). The signed-in app (/app) gets every namespace except the marketing copy and the admin console.
 */
export const AREA_CLIENT_MESSAGES = {
  auth: AUTH_FLOW,
  onboarding: ["onboarding", ...AUTH_FLOW],
  invite: ["team"],
  billing: ["subscription"],
  admin: ["admin"],
} as const satisfies Record<string, readonly string[]>;

export const APP_EXCLUDED_MESSAGES = ["landing", "admin"] as const;
