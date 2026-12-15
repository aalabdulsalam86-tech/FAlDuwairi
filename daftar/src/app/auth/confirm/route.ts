import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { supabaseServer } from "@/server/supabase";
import { ensureProfile } from "@/server/services/account";
import { safeNext } from "@/lib/validation/auth";

export const dynamic = "force-dynamic";

const TYPES = ["signup", "email", "recovery", "email_change", "invite", "magiclink"] as const satisfies readonly EmailOtpType[];
type ConfirmType = (typeof TYPES)[number];

/** Where each link type continues when the email does not say otherwise. */
const DEFAULT_NEXT: Record<ConfirmType, string> = {
  signup: "/onboarding",
  email: "/onboarding",
  invite: "/onboarding",
  magiclink: "/app/dashboard",
  recovery: "/reset-password",
  email_change: "/app/settings/profile?notice=email_changed",
};

function to(request: NextRequest, path: string): NextResponse {
  const res = NextResponse.redirect(new URL(path, request.nextUrl.origin), { status: 303 });
  res.headers.set("Cache-Control", "no-store");
  return res;
}

/**
 * Email links that carry a token hash (works in any browser, unlike the PKCE code):
 * /auth/confirm?token_hash=…&type=signup|recovery|email_change[&next=/path]
 * Requires the Supabase email templates to link here (see the module report).
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const tokenHash = params.get("token_hash");
  const type = params.get("type");
  if (!tokenHash || !type || !(TYPES as readonly string[]).includes(type) || tokenHash.length > 512) {
    return to(request, "/login?notice=link_invalid");
  }
  const kind = type as ConfirmType;
  // A recovery link always lands on the reset form, whatever `next` says.
  const next = kind === "recovery" ? "/reset-password" : safeNext(params.get("next"), DEFAULT_NEXT[kind]);

  const supabase = await supabaseServer();
  const { data, error } = await supabase.auth.verifyOtp({ type: kind, token_hash: tokenHash });
  if (error || !data.user) {
    return to(request, `/login?notice=${error?.code === "otp_expired" ? "link_expired" : "link_invalid"}`);
  }
  await ensureProfile(data.user);
  const needsMfa = (data.user.factors ?? []).some((f) => f.status === "verified");
  return to(request, needsMfa ? `/login/mfa?next=${encodeURIComponent(next)}` : next);
}
