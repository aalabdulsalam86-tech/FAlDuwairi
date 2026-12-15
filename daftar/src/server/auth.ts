import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { supabaseServer } from "./supabase";
import { withUser } from "./db";
import { AppError } from "./errors";

export interface SessionUser {
  id: string;
  email: string;
  /** Authenticator assurance level: aal2 when a second factor was verified this session. */
  aal: "aal1" | "aal2";
}

export interface Profile {
  id: string;
  email: string;
  fullName: string | null;
  locale: "ar" | "en";
  theme: "light" | "dark" | "system";
  isPlatformAdmin: boolean;
  lastBusinessId: string | null;
}

/** Verified user for this request (JWT signature checked by Supabase), or null. */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const supabase = await supabaseServer();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims?.sub) return null;
  const claims = data.claims as { sub: string; email?: string; aal?: string };
  return { id: claims.sub, email: claims.email ?? "", aal: claims.aal === "aal2" ? "aal2" : "aal1" };
});

/** Loads (and on first visit creates) the profile row for the signed-in user. */
export const getProfile = cache(async (): Promise<Profile | null> => {
  const user = await getSessionUser();
  if (!user) return null;
  return withUser(user.id, async (tx) => {
    const existing = await tx<Profile[]>`
      select id, email, full_name, locale, theme, is_platform_admin, last_business_id
      from app.profiles where id = ${user.id}`;
    if (existing[0]) return existing[0];
    const created = await tx<Profile[]>`
      insert into app.profiles (id, email) values (${user.id}, ${user.email})
      on conflict (id) do nothing
      returning id, email, full_name, locale, theme, is_platform_admin, last_business_id`;
    return created[0] ?? null;
  });
});

export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  return user;
}

/** For server actions: throws instead of redirecting. */
export async function assertUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) throw new AppError("unauthenticated");
  return user;
}
