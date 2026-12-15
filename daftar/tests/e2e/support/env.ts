import { existsSync } from "node:fs";
import path from "node:path";

// Playwright runs outside Next.js: load the same env files the app uses (first one wins per variable).
for (const file of [".env.test.local", ".env.local", ".env.test"]) {
  const full = path.resolve(__dirname, "../../..", file);
  if (existsSync(full)) process.loadEnvFile(full);
}

function need(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set (run \`npm run env:local\` with the local stack running)`);
  return value;
}

export const e2eEnv = {
  get databaseUrl() {
    return need("DATABASE_URL");
  },
  get supabaseUrl() {
    return need("NEXT_PUBLIC_SUPABASE_URL");
  },
  get serviceRoleKey() {
    return need("SUPABASE_SERVICE_ROLE_KEY");
  },
  get billingWebhookSecret() {
    return need("BILLING_WEBHOOK_SECRET");
  },
  mailpitUrl: process.env.MAILPIT_URL ?? "http://127.0.0.1:54324",
};

/** E2E tests create and delete users; refuse to run against anything but a local database. */
export function assertLocalDatabase(): void {
  const host = new URL(e2eEnv.databaseUrl).hostname;
  if (!["127.0.0.1", "localhost", "db", "postgres"].includes(host) && process.env.ALLOW_REMOTE_E2E !== "true") {
    throw new Error(`Refusing to run E2E tests against ${host}. Set ALLOW_REMOTE_E2E=true for a disposable database.`);
  }
}
