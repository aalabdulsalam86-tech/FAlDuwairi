import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ShieldCheck } from "lucide-react";
import { getSessionState } from "@/server/auth";
import { safeNext } from "@/lib/validation/auth";
import { AuthCard } from "../../_components/auth-card";
import { MfaForm } from "../../_components/mfa-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("auth.mfa");
  return { title: t("title"), robots: { index: false } };
}

/** Second sign-in step for accounts with an authenticator app (session is aal1, account needs aal2). */
export default async function MfaPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const next = safeNext(typeof sp.next === "string" ? sp.next : null);
  const state = await getSessionState();
  if (!state) redirect(`/login?next=${encodeURIComponent(next)}`);
  if (!state.mfaRequired) redirect(next);
  const t = await getTranslations("auth.mfa");
  return (
    <AuthCard icon={<ShieldCheck />} title={t("title")} subtitle={t("subtitle")}>
      <p className="mb-4 text-sm text-muted">
        {t("signedInAs")}{" "}
        <span className="font-medium text-foreground" dir="ltr">
          {state.user.email}
        </span>
      </p>
      <MfaForm next={next} />
    </AuthCard>
  );
}
