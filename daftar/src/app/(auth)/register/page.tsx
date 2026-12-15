import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getSessionState } from "@/server/auth";
import { oauthProviders } from "@/server/services/account";
import { TRIAL_DAYS } from "@/lib/entitlements";
import { safeNext } from "@/lib/validation/auth";
import { AuthCard } from "../_components/auth-card";
import { OAuthButtons } from "../_components/oauth-buttons";
import { RegisterForm } from "../_components/register-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("auth.register");
  return { title: t("title") };
}

export default async function RegisterPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const next = safeNext(typeof sp.next === "string" ? sp.next : null, "/onboarding");
  const state = await getSessionState();
  if (state?.mfaRequired) redirect(`/login/mfa?next=${encodeURIComponent(next)}`);
  if (state) redirect(next);
  const t = await getTranslations("auth.register");
  const demo = next.startsWith("/onboarding?demo=1");
  return (
    <AuthCard
      title={t("title")}
      subtitle={demo ? t("subtitleDemo") : t("subtitle", { days: TRIAL_DAYS })}
      footer={
        <p>
          {t("haveAccount")}{" "}
          <Link
            href={next === "/onboarding" ? "/login" : `/login?next=${encodeURIComponent(next)}`}
            className="font-semibold text-primary underline-offset-4 hover:underline"
          >
            {t("login")}
          </Link>
        </p>
      }
    >
      <div className="flex flex-col gap-5">
        <OAuthButtons providers={oauthProviders()} next={next} />
        <RegisterForm next={next} />
      </div>
    </AuthCard>
  );
}
