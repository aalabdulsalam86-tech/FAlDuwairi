"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSessionUser, getProfile } from "@/server/auth";
import { BUSINESS_COOKIE } from "@/server/context";
import { withUser } from "@/server/db";
import { env } from "@/server/env";
import { createDemoBusiness, findDemoBusiness, resetDemoBusiness } from "@/server/demo";
import { rateLimit } from "@/server/rate-limit";

async function selectBusiness(userId: string, businessId: string) {
  await withUser(userId, (tx) => tx`update app.profiles set last_business_id = ${businessId} where id = ${userId}`);
  (await cookies()).set(BUSINESS_COOKIE, businessId, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 365,
  });
}

/** Opens (creating on first use) the signed-in user's own fictional demo business. */
export async function openDemoAction(): Promise<void> {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=/app/dashboard");
  if (!env().DEMO_ENABLED) redirect("/app/dashboard");
  const locale = (await getProfile())?.locale ?? "ar";
  let id = await findDemoBusiness(user.id);
  if (!id) {
    await rateLimit(`demo:create:${user.id}`, 5, 3600);
    id = await createDemoBusiness(user.id, locale);
  }
  await selectBusiness(user.id, id);
  redirect("/app/dashboard");
}

/** Rebuilds the demo business from scratch (only the user's own is_demo business is touched). */
export async function resetDemoAction(): Promise<void> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (!env().DEMO_ENABLED) redirect("/app/dashboard");
  const locale = (await getProfile())?.locale ?? "ar";
  await rateLimit(`demo:reset:${user.id}`, 5, 3600);
  const id = await resetDemoBusiness(user.id, locale);
  await selectBusiness(user.id, id);
  redirect("/app/dashboard");
}
