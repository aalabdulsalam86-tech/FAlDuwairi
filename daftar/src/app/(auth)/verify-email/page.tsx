import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { MailCheck } from "lucide-react";
import { emailField } from "@/lib/validation/auth";
import { AuthCard } from "../_components/auth-card";
import { ResendVerification } from "../_components/resend-verification";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("auth.verify");
  return { title: t("title"), robots: { index: false } };
}

/** "Check your inbox" after sign-up. The same page is shown for new and already-registered addresses. */
export default async function VerifyEmailPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const parsed = emailField.safeParse(typeof sp.email === "string" ? sp.email : "");
  const email = parsed.success ? parsed.data : null;
  const t = await getTranslations("auth.verify");
  return (
    <AuthCard
      icon={<MailCheck />}
      title={t("title")}
      subtitle={email ? t.rich("body", {
              address: email,
              email: (chunks) => (
                <strong dir="ltr" className="font-semibold text-foreground">
                  {chunks}
                </strong>
              ),
            }) : t("bodyNoEmail")}
      footer={
        <div className="flex flex-col items-center gap-1">
          <Link href="/login" className="inline-flex min-h-11 items-center font-semibold text-primary underline-offset-4 hover:underline">
            {t("toLogin")}
          </Link>
          <Link href="/register" className="inline-flex min-h-11 items-center text-muted underline-offset-4 hover:text-foreground hover:underline">
            {t("wrongEmail")}
          </Link>
        </div>
      }
    >
      <ul className="mb-5 flex list-disc flex-col gap-1.5 ps-5 text-sm text-muted">
        <li>{t("tipSpam")}</li>
        <li>{t("tipSameBrowser")}</li>
        <li>{t("tipExisting")}</li>
      </ul>
      <ResendVerification initialEmail={email} />
    </AuthCard>
  );
}
