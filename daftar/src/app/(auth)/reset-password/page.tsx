import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { LockKeyhole } from "lucide-react";
import { getSessionState } from "@/server/auth";
import { isPasswordRecoverySession } from "@/server/services/account";
import { Button } from "@/components/ui/button";
import { AuthCard } from "../_components/auth-card";
import { ResetPasswordForm } from "../_components/reset-password-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("auth.reset");
  return { title: t("title"), robots: { index: false } };
}

/** Reached from the recovery email (the link signs the user in). Accounts with 2FA pass it first. */
export default async function ResetPasswordPage() {
  const state = await getSessionState();
  if (state?.mfaRequired) redirect(`/login/mfa?next=${encodeURIComponent("/reset-password")}`);
  const t = await getTranslations("auth.reset");
  // Only a session opened from the recovery email may set a password without the current one.
  if (!state || !(await isPasswordRecoverySession())) {
    return (
      <AuthCard icon={<LockKeyhole />} title={t("expiredTitle")} subtitle={t("expiredBody")}>
        <Button asChild size="lg" className="w-full">
          <Link href="/forgot-password">{t("requestNew")}</Link>
        </Button>
      </AuthCard>
    );
  }
  return (
    <AuthCard icon={<LockKeyhole />} title={t("title")} subtitle={t("subtitle")}>
      <ResetPasswordForm email={state.user.email} />
    </AuthCard>
  );
}
