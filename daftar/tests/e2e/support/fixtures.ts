import { test as base, expect, type Locator, type Page } from "@playwright/test";
import { closeDb } from "./db";
import { sessionCookies } from "./session";
import type { E2EUser } from "./users";

export { expect };

interface TestFixtures {
  /**
   * Signs this test's browser context in as `user` (session cookies from Supabase Auth, cached per worker) and
   * optionally sets the interface language cookie. Journeys about sign-in itself use the UI instead.
   */
  signIn: (user: E2EUser, opts?: { locale?: "ar" | "en" }) => Promise<void>;
}

interface WorkerFixtures {
  dbTeardown: void;
}

export const test = base.extend<TestFixtures, WorkerFixtures>({
  // (The fixture callback is named `provide`, not `use`, so the React hooks lint rule does not misfire.)
  signIn: async ({ context, baseURL }, provide) => {
    await provide(async (user, opts) => {
      if (!baseURL) throw new Error("baseURL is not configured");
      await context.addCookies(await sessionCookies(user, baseURL));
      if (opts?.locale) await context.addCookies([{ name: "NEXT_LOCALE", value: opts.locale, url: baseURL }]);
    });
  },
  // Close the seeding connection when the worker shuts down.
  dbTeardown: [
    async ({}, provide) => {
      await provide();
      await closeDb();
    },
    { scope: "worker", auto: true },
  ],
});

/** Most data journeys run once, on the desktop project; the mobile project covers navigation and order entry. */
export const DESKTOP_ONLY = "data journey covered on the desktop project";

/** Element by its exact id (ids in this app contain dots, e.g. "items.0.name", which CSS #id cannot express). */
export function byId(page: Page | Locator, id: string): Locator {
  return page.locator(`[id="${id}"]`);
}

/** The UUID at the end of the current URL path (e.g. /app/orders/<id>). */
export function idFromUrl(page: Page): string {
  const match = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:[/?#]|$)/.exec(page.url());
  if (!match?.[1]) throw new Error(`no id in ${page.url()}`);
  return match[1];
}

export const UUID_PATH = (prefix: string) => new RegExp(`${prefix}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`);
