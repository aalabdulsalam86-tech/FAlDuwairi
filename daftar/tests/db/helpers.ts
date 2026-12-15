import { randomUUID } from "node:crypto";
import { sql, withSystem, withUser } from "@/server/db";
import { contextFor, type BusinessContext, type Role } from "@/server/context";
import { toAppError } from "@/server/errors";

export interface TestUser {
  id: string;
  email: string;
}

const createdUsers: string[] = [];

export async function createUser(label = "user"): Promise<TestUser> {
  const id = randomUUID();
  const email = `${label}-${id.slice(0, 8)}@test.daftar.local`;
  await withSystem((tx) => tx`insert into app.profiles (id, email) values (${id}, ${email})`);
  createdUsers.push(id);
  return { id, email };
}

export async function createBusiness(
  ownerId: string,
  opts: { plan?: "free" | "starter" | "business" | "pro"; name?: string; category?: string } = {},
): Promise<string> {
  const slug = `t-${randomUUID().slice(0, 13)}`;
  const [row] = await withUser(ownerId, (tx) => tx<{ id: string }[]>`
    select app.create_business(${opts.name ?? "متجر اختبار"}, ${slug}, ${opts.category ?? "perfume"}, 'KW', 'KWD', 'Asia/Kuwait', 'ar',
      ${["instagram"]}, false) as id`);
  const id = row!.id;
  await withSystem(async (tx) => {
    await tx`update app.businesses set onboarding_completed_at = now() where id = ${id}`;
    if (opts.plan && opts.plan !== "free") {
      const [existing] = await tx`select 1 from app.subscriptions where owner_id = ${ownerId} and status in ('trialing','active','past_due')`;
      if (!existing) {
        await tx`insert into app.subscriptions (owner_id, plan_id, status, current_period_start, current_period_end)
          values (${ownerId}, ${opts.plan}, 'active', now(), now() + interval '30 days')`;
      }
    }
  });
  return id;
}

export async function addMember(businessId: string, userId: string, role: Exclude<Role, "owner">): Promise<void> {
  await withSystem((tx) => tx`insert into app.business_members (business_id, user_id, role) values (${businessId}, ${userId}, ${role})`);
}

export async function ctxFor(userId: string, businessId: string): Promise<BusinessContext> {
  const ctx = await contextFor(userId, businessId);
  if (!ctx) throw new Error(`no context for ${userId} in ${businessId}`);
  return ctx;
}

/** Deletes everything the tests created (businesses cascade; append-only tables allow purge here only). */
export async function cleanup(): Promise<void> {
  const ids = createdUsers.splice(0);
  if (ids.length === 0) return;
  await withSystem(async (tx) => {
    await tx`select set_config('app.allow_purge', 'on', true)`;
    await tx`delete from app.businesses where owner_id = any(${ids}::uuid[])`;
    await tx`delete from app.subscriptions where owner_id = any(${ids}::uuid[])`;
    await tx`delete from app.business_members where user_id = any(${ids}::uuid[])`;
    await tx`delete from app.profiles where id = any(${ids}::uuid[])`;
  });
}

export async function closeDb(): Promise<void> {
  await sql().end({ timeout: 5 });
}

/** Expects an async call to fail with a given AppError code (or Postgres error code). */
export async function expectCode(promise: Promise<unknown>, code: string): Promise<void> {
  try {
    await promise;
  } catch (error) {
    // Postgres codes (e.g. 42501) are checked as raised; everything else as the AppError code users would see.
    const raw = (error as { code?: string }).code;
    if (raw === code) return;
    const got = toAppError(error).code;
    if (got === code) return;
    throw new Error(`expected error code ${code}, got ${got ?? "none"}: ${(error as Error).message}`);
  }
  throw new Error(`expected error code ${code}, but the call succeeded`);
}
