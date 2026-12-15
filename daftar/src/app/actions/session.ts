"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/server/auth";
import { BUSINESS_COOKIE } from "@/server/context";
import { isUuid, withUser } from "@/server/db";
import { supabaseServer } from "@/server/supabase";

export async function switchBusinessAction(businessId: string): Promise<void> {
  const user = await getSessionUser();
  if (!user || !isUuid(businessId)) redirect("/login");
  const ok = await withUser(user.id, async (tx) => {
    const rows = await tx`select 1 from app.business_members where business_id = ${businessId}
      and user_id = ${user.id} and status = 'active'`;
    if (rows.length === 0) return false;
    await tx`update app.profiles set last_business_id = ${businessId} where id = ${user.id}`;
    return true;
  });
  if (ok) {
    (await cookies()).set(BUSINESS_COOKIE, businessId, { path: "/", httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 60 * 60 * 24 * 365 });
  }
  redirect("/app/dashboard");
}

export async function signOutAction(scope: "local" | "global" = "local"): Promise<void> {
  const supabase = await supabaseServer();
  await supabase.auth.signOut({ scope });
  (await cookies()).delete(BUSINESS_COOKIE);
  redirect("/login");
}
