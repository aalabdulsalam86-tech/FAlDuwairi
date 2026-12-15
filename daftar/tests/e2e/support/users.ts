import { randomUUID } from "node:crypto";
import { asUser, db } from "./db";
import { e2eEnv } from "./env";

export interface E2EUser {
  id: string;
  email: string;
  password: string;
}

export const TEST_PASSWORD = "Daftar-e2e-2026";

async function adminFetch(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${e2eEnv.supabaseUrl}/auth/v1${path}`, {
    ...init,
    headers: {
      apikey: e2eEnv.serviceRoleKey,
      Authorization: `Bearer ${e2eEnv.serviceRoleKey}`,
      "Content-Type": "application/json",
      ...init.headers,
    },
  });
}

/** Unique fictional address in the reserved .test domain style (local Mailpit receives everything). */
export function uniqueEmail(label: string): string {
  return `${label}-${randomUUID().slice(0, 8)}@e2e.daftar.local`;
}

/** Creates a confirmed auth user plus profile, skipping the email step (journeys that test sign-up use the UI). */
export async function createConfirmedUser(label = "seller", locale: "ar" | "en" = "ar"): Promise<E2EUser> {
  const email = uniqueEmail(label);
  const res = await adminFetch("/admin/users", {
    method: "POST",
    body: JSON.stringify({ email, password: TEST_PASSWORD, email_confirm: true, user_metadata: { full_name: "مستخدم اختبار" } }),
  });
  if (!res.ok) throw new Error(`create user failed: ${res.status} ${await res.text()}`);
  const { id } = (await res.json()) as { id: string };
  await db()`insert into app.profiles (id, email, full_name, locale) values (${id}, ${email}, 'مستخدم اختبار', ${locale})
    on conflict (id) do nothing`;
  return { id, email, password: TEST_PASSWORD };
}

export interface SeededBusiness {
  id: string;
  slug: string;
}

/** Creates an onboarded business owned by `ownerId`, optionally on a paid plan (no billing provider involved). */
export async function seedBusiness(
  ownerId: string,
  opts: { name?: string; plan?: "free" | "starter" | "business" | "pro" } = {},
): Promise<SeededBusiness> {
  const slug = `e2e-${randomUUID().slice(0, 12)}`;
  const [row] = await asUser(ownerId, (tx) => tx<{ id: string }[]>`
    select app.create_business(${opts.name ?? "متجر العطور"}, ${slug}, 'perfume', 'KW', 'KWD', 'Asia/Kuwait', 'ar',
      ${["instagram"]}, false) as id`);
  const id = row!.id;
  await db()`update app.businesses set onboarding_completed_at = now() where id = ${id}`;
  await db()`update app.profiles set last_business_id = ${id} where id = ${ownerId}`;
  if (opts.plan && opts.plan !== "free") {
    await db()`delete from app.subscriptions where owner_id = ${ownerId}`;
    await db()`insert into app.subscriptions (owner_id, plan_id, status, current_period_start, current_period_end)
      values (${ownerId}, ${opts.plan}, 'active', now(), now() + interval '30 days')`;
  }
  return { id, slug };
}

/** Removes a test user and everything they own (append-only tables allow purge only inside this transaction). */
export async function deleteUser(userId: string): Promise<void> {
  await db().begin(async (tx) => {
    await tx`select set_config('app.allow_purge', 'on', true)`;
    await tx`update app.profiles set last_business_id = null where id = ${userId}`;
    await tx`delete from app.businesses where owner_id = ${userId}`;
    // Subscription billing (System A) rows reference the owner and the subscription without cascades.
    await tx`delete from app.webhook_events where payload -> 'data' ->> 'reference' in
      (select provider_reference from app.billing_checkouts where owner_id = ${userId})`;
    await tx`delete from app.billing_transactions where owner_id = ${userId}`;
    await tx`delete from app.subscription_invoices where owner_id = ${userId}`;
    await tx`delete from app.billing_checkouts where owner_id = ${userId}`;
    await tx`delete from app.coupon_redemptions where owner_id = ${userId}`;
    await tx`delete from app.notifications where user_id = ${userId}`;
    await tx`delete from app.subscriptions where owner_id = ${userId}`;
    await tx`delete from app.business_members where user_id = ${userId}`;
    await tx`delete from app.profiles where id = ${userId}`;
  });
  await adminFetch(`/admin/users/${userId}`, { method: "DELETE" });
}

/** Auth user id for an address (for users created through the sign-up UI). */
export async function userIdByEmail(email: string): Promise<string | null> {
  const [row] = await db()<{ id: string }[]>`select id from auth.users where email = ${email.toLowerCase()}`;
  return row?.id ?? null;
}

/** Deletes leftovers of earlier aborted runs: e2e users (reserved test domain) created more than `hours` ago. */
export async function purgeStaleE2EUsers(hours = 2): Promise<number> {
  const rows = await db()<{ id: string }[]>`
    select id from auth.users where email like '%@e2e.daftar.local' and created_at < now() - make_interval(hours => ${hours})`;
  for (const r of rows) await deleteUser(r.id);
  return rows.length;
}
