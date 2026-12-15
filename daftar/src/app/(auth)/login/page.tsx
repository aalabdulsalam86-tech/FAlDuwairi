import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getSessionState } from "@/server/auth";
import { oauthProviders } from "@/server/services/account";
import { safeNext } from "@/lib/validation/auth";
import { AuthCard } from "../_components/auth-card";
import { Notice } from "../_components/notice";
import { OAuthButtons } from "../_components/oauth-buttons";
import { LoginForm } from "../_components/login-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("auth.login");
  return { title: t("title"), robots: { index: false } };
}

const NOTICES = ["link_invalid", "link_expired", "account_deleted", "signed_out", "password_updated"] as const;
type NoticeKey = (typeof NOTICES)[number];

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const next = safeNext(typeof sp.next === "string" ? sp.next : null);
  const state = await getSessionState();
  if (state?.mfaRequired) redirect(`/login/mfa?next=${encodeURIComponent(next)}`);
  if (state) redirect(next);

  const t = await getTranslations("auth");
  const notice = typeof sp.notice === "string" && (NOTICES as readonly string[]).includes(sp.notice) ? (sp.notice as NoticeKey) : null;
  const registerHref = next === "/app/dashboard" ? "/register" : `/register?next=${encodeURIComponent(next)}`;

  return (
    <AuthCard
      title={t("login.title")}
      subtitle={t("login.subtitle")}
      footer={
        <div className="flex flex-col items-center gap-1">
          <p>
            {t("login.noAccount")}{" "}
            <Link href={registerHref} className="font-semibold text-primary underline-offset-4 hover:underline">
              {t("login.register")}
            </Link>
          </p>
          <Link
            href={`/register?next=${encodeURIComponent("/onboarding?demo=1")}`}
            className="inline-flex min-h-11 items-center text-sm text-muted underline-offset-4 hover:text-foreground hover:underline"
          >
            {t("login.tryDemo")}
          </Link>
        </div>
      }
    >
      {notice ? (
        <Notice tone={notice === "link_invalid" || notice === "link_expired" ? "warning" : "success"} className="mb-5">
          {t(`notice.${notice}`)}
        </Notice>
      ) : null}
      <div className="flex flex-col gap-5">
        <OAuthButtons providers={oauthProviders()} next={next} />
        <LoginForm next={next} />
      </div>
    </AuthCard>
  );
}
