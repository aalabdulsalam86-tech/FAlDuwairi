"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { getSessionUser } from "@/server/auth";
import { BUSINESS_COOKIE } from "@/server/context";
import { AppError } from "@/server/errors";
import { runFlow } from "@/server/services/account";
import { checkSlug, completeOnboarding } from "@/server/services/onboarding";
import type { FlowResult } from "@/lib/validation/auth";

export async function checkSlugAction(slug: string): Promise<FlowResult<{ available: boolean; valid: boolean; suggestion: string | null }>> {
  return runFlow(async () => {
    const user = await getSessionUser();
    if (!user) throw new AppError("unauthenticated");
    return checkSlug(user, slug);
  });
}

/** FormData: `payload` (JSON of the wizard values) and optional `logo` file. */
export async function completeOnboardingAction(form: FormData): Promise<FlowResult<{ businessId: string; trialStarted: boolean; logoSaved: boolean }>> {
  return runFlow(async () => {
    const user = await getSessionUser();
    if (!user) throw new AppError("unauthenticated");
    const payload = form.get("payload");
    let raw: unknown = null;
    try {
      raw = typeof payload === "string" ? JSON.parse(payload) : null;
    } catch {
      throw new AppError("validation");
    }
    const result = await completeOnboarding(user, raw, form.get("logo"));
    (await cookies()).set(BUSINESS_COOKIE, result.businessId, {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: 60 * 60 * 24 * 365,
    });
    revalidatePath("/app", "layout");
    return result;
  });
}
