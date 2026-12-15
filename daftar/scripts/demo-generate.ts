/**
 * Builds (or rebuilds) the fictional "Rose Desserts" demo business for a local user.
 *
 *   npm run demo:generate -- --email demo@daftar.local [--password <pw>] [--locale ar|en]
 *
 * Creates the auth user on the LOCAL Supabase stack if it does not exist. Refuses to run against a
 * non-local database unless --allow-remote is given, so demo data cannot land in production by accident.
 */
import { randomBytes } from "node:crypto";
import { parseArgs } from "node:util";
import { createClient } from "@supabase/supabase-js";
import { sql, withSystem } from "@/server/db";
import { env } from "@/server/env";
import { resetDemoBusiness } from "@/server/demo";

async function main() {
  const { values } = parseArgs({
    options: {
      email: { type: "string", default: "demo@daftar.local" },
      password: { type: "string" },
      locale: { type: "string", default: "ar" },
      "allow-remote": { type: "boolean", default: false },
    },
  });
  const e = env();
  const local = /@(127\.0\.0\.1|localhost|db)(:\d+)?\//.test(e.DATABASE_URL);
  if (!local && !values["allow-remote"]) throw new Error("DATABASE_URL is not local. Pass --allow-remote to confirm.");
  if (!e.SUPABASE_SERVICE_ROLE_KEY) throw new Error("SUPABASE_SERVICE_ROLE_KEY is required to create the local user.");

  const admin = createClient(e.NEXT_PUBLIC_SUPABASE_URL, e.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const email = values.email!.toLowerCase();
  let password = values.password;
  const [existing] = await withSystem((tx) => tx<{ id: string }[]>`select id from auth.users where email = ${email}`);
  let userId = existing?.id;
  if (!userId) {
    password ??= randomBytes(9).toString("base64url") + "7a";
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error || !data.user) throw new Error(`Could not create user: ${error?.message}`);
    userId = data.user.id;
  } else if (password) {
    // Local convenience: --password also resets the password of an existing local user.
    const { error } = await admin.auth.admin.updateUserById(userId, { password });
    if (error) throw new Error(`Could not update password: ${error.message}`);
  }
  const locale = values.locale === "en" ? "en" : "ar";
  await withSystem((tx) => tx`insert into app.profiles (id, email, locale) values (${userId!}, ${email}, ${locale}) on conflict (id) do nothing`);

  const started = Date.now();
  const businessId = await resetDemoBusiness(userId, locale);
  const [stats] = await withSystem((tx) => tx<{ orders: number; customers: number; payments: number; expenses: number; movements: number }[]>`
    select (select count(*)::int from app.orders where business_id = ${businessId}) as orders,
           (select count(*)::int from app.customers where business_id = ${businessId}) as customers,
           (select count(*)::int from app.payments where business_id = ${businessId}) as payments,
           (select count(*)::int from app.expenses where business_id = ${businessId}) as expenses,
           (select count(*)::int from app.inventory_movements where business_id = ${businessId}) as movements`);
  console.log(`Demo business ${businessId} ready in ${Date.now() - started} ms for ${email}`);
  console.log(stats);
  if (password && !existing) console.log(`New local user password: ${password}`);
  await sql().end();
}

main().catch(async (err) => {
  console.error(err instanceof Error ? err.message : err);
  await sql().end({ timeout: 1 }).catch(() => undefined);
  process.exit(1);
});
