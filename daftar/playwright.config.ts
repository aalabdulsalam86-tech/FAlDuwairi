import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests run against a production build (`npm run build`) served by `next start`,
 * with the local Supabase stack running (`npm run db:start`, `npm run env:local`).
 * Set PW_REUSE_SERVER=1 to test an already running server.
 */
const port = Number(process.env.E2E_PORT ?? 3100);
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${port}`;
// Use a preinstalled Chromium when present (cloud dev boxes); CI installs its own with `playwright install`.
const localChromium = process.env.PW_CHROMIUM_PATH ?? (existsSync("/opt/pw-browsers/chromium") ? "/opt/pw-browsers/chromium" : undefined);
const launchOptions = localChromium ? { executablePath: localChromium } : {};

export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    locale: "ar-KW",
    timezoneId: "Asia/Kuwait",
    trace: "off",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "mobile", use: { ...devices["Pixel 7"], launchOptions } },
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1366, height: 860 }, launchOptions } },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: `npx next start -p ${port}`,
        url: `${baseURL}/login`,
        reuseExistingServer: Boolean(process.env.PW_REUSE_SERVER),
        timeout: 120_000,
        // The sandbox billing provider is refused in production builds unless explicitly allowed (test-only).
        env: { NODE_ENV: "production", BILLING_SANDBOX_ALLOWED: "true" },
      },
});
