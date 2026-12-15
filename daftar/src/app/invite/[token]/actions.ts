"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { assertUser, getProfile } from "@/server/auth";
import { BUSINESS_COOKIE } from "@/server/context";
import { runAction } from "@/server/actions";
import { AppError } from "@/server/errors";
import { supabaseServer } from "@/server/supabase";
import { acceptInvitation } from "@/server/services/team";
import { isInviteToken } from "@/lib/validation/team";

/** Accepts the invitation, makes its business the current one and opens the dashboard. */
export async function acceptInvitationAction(token: string) {
  const result = await runAction(async () => {
    const user = await assertUser();
    // Makes sure the profile row exists before the membership references it.
    if (!(await getProfile())) throw new AppError("unauthenticated");
    return acceptInvitation(user, token);
  });
  if (!result.ok) return result;
  (await cookies()).set(BUSINESS_COOKIE, result.data.businessId, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 365,
  });
  redirect("/app/dashboard");
}

/** Signs out and comes back to the same invitation after signing in with another account. */
export async function switchAccountAction(token: string): Promise<void> {
  const supabase = await supabaseServer();
  await supabase.auth.signOut({ scope: "local" });
  (await cookies()).delete(BUSINESS_COOKIE);
  redirect(isInviteToken(token) ? `/login?next=${encodeURIComponent(`/invite/${token}`)}` : "/login");
}
