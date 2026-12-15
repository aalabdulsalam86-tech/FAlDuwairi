"use server";

import { redirect } from "next/navigation";
import { supabaseServer } from "@/server/supabase";
import { clientIp, rateLimit } from "@/server/rate-limit";
import {
  callbackUrl,
  completePasswordReset,
  loginWithPassword,
  oauthProviders,
  registerAccount,
  resendVerification,
  runFlow,
  sendPasswordReset,
  verifyLoginMfa,
} from "@/server/services/account";
import { safeNext, type FlowResult } from "@/lib/validation/auth";

/** Returns where to go next; the form navigates (keeps the pending state visible until the new page loads). */
export async function loginAction(raw: unknown): Promise<FlowResult<{ redirectTo: string }>> {
  return runFlow(() => loginWithPassword(raw));
}

export async function registerAction(raw: unknown): Promise<FlowResult<{ redirectTo: string }>> {
  return runFlow(() => registerAccount(raw));
}

export async function resendVerificationAction(raw: unknown): Promise<FlowResult> {
  return runFlow(() => resendVerification(raw));
}

export async function forgotPasswordAction(raw: unknown): Promise<FlowResult> {
  return runFlow(() => sendPasswordReset(raw));
}

export async function resetPasswordAction(raw: unknown): Promise<FlowResult<{ redirectTo: string }>> {
  return runFlow(() => completePasswordReset(raw));
}

export async function verifyMfaAction(raw: unknown, next: unknown): Promise<FlowResult<{ redirectTo: string }>> {
  return runFlow(() => verifyLoginMfa(raw, next));
}

/** Google / Apple sign-in (only when enabled for this deployment). PKCE: the verifier is kept in a cookie. */
export async function oauthAction(provider: string, next: unknown): Promise<FlowResult> {
  const enabled = oauthProviders();
  const result = await runFlow(async () => {
    if (provider !== "google" && provider !== "apple") throw new Error("unknown provider");
    if (!enabled.includes(provider)) return { url: null };
    await rateLimit(`oauth:ip:${await clientIp()}`, 30, 900);
    const supabase = await supabaseServer();
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo: callbackUrl(safeNext(next)), skipBrowserRedirect: true },
    });
    if (error || !data.url) return { url: null };
    return { url: data.url };
  });
  if (!result.ok) return result;
  if (!result.data.url) return { ok: false, error: "provider_disabled" };
  redirect(result.data.url);
}
