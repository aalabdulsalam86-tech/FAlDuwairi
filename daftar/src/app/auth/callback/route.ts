import { NextResponse, type NextRequest } from "next/server";
import { supabaseServer } from "@/server/supabase";
import { ensureProfile } from "@/server/services/account";
import { safeNext } from "@/lib/validation/auth";

export const dynamic = "force-dynamic";

/** Redirect within this origin. `path` is always a safeNext() result or a fixed path (starts with a single "/"). */
function to(request: NextRequest, path: string): NextResponse {
  const res = NextResponse.redirect(new URL(path, request.nextUrl.origin), { status: 303 });
  res.headers.set("Cache-Control", "no-store");
  return res;
}

/**
 * PKCE callback for email confirmation, password recovery and Google/Apple sign-in.
 * Exchanges ?code for a session (the code verifier cookie was set when the flow started in this browser),
 * then continues to a same-origin `next` path only.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const next = safeNext(params.get("next"), "/app/dashboard");
  const code = params.get("code");
  const providerError = params.get("error_code") ?? params.get("error");

  if (!code || providerError) {
    return to(request, `/login?notice=${providerError === "otp_expired" ? "link_expired" : "link_invalid"}`);
  }

  const supabase = await supabaseServer();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.user) {
    // Typical cause: the link was opened in another browser (no verifier). An email address is confirmed
    // by Supabase before this redirect, so signing in normally works.
    return to(request, "/login?notice=link_invalid");
  }

  await ensureProfile(data.user);
  const needsMfa = (data.user.factors ?? []).some((f) => f.status === "verified");
  return to(request, needsMfa ? `/login/mfa?next=${encodeURIComponent(next)}` : next);
}
