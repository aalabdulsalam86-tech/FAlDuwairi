#!/usr/bin/env node
// Writes .env.local for development/CI from .env.example plus the running local Supabase stack
// (`npx supabase status -o env`). Generates random local secrets. Never use these values in production.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const force = process.argv.includes("--force");
if (existsSync(".env.local") && !force) {
  console.log(".env.local already exists (use --force to overwrite)");
  process.exit(0);
}
const status = execFileSync("npx", ["supabase", "status", "-o", "env"], { encoding: "utf8" });
const vals = Object.fromEntries([...status.matchAll(/^([A-Z_0-9]+)="(.*)"$/gm)].map((m) => [m[1], m[2]]));
for (const key of ["DB_URL", "API_URL", "ANON_KEY", "SERVICE_ROLE_KEY"]) {
  if (!vals[key]) throw new Error(`supabase status did not return ${key}; is the stack running? (npm run db:start)`);
}
const set = {
  DATABASE_URL: vals.DB_URL,
  NEXT_PUBLIC_SUPABASE_URL: vals.API_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: vals.ANON_KEY,
  SUPABASE_SERVICE_ROLE_KEY: vals.SERVICE_ROLE_KEY,
  CRON_SECRET: randomBytes(16).toString("hex"),
  BILLING_WEBHOOK_SECRET: randomBytes(16).toString("hex"),
  PUBLIC_LINK_SECRET: randomBytes(32).toString("hex"),
  ...(process.env.PDF_CHROMIUM_PATH ? { PDF_CHROMIUM_PATH: process.env.PDF_CHROMIUM_PATH } : {}),
};
let text = readFileSync(".env.example", "utf8");
for (const [key, value] of Object.entries(set)) {
  const re = new RegExp(`^${key}=.*$`, "m");
  text = re.test(text) ? text.replace(re, `${key}=${value}`) : `${text}\n${key}=${value}\n`;
}
writeFileSync(".env.local", text);
console.log("Wrote .env.local from the local Supabase stack");
