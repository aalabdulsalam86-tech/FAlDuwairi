import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { MailCheck, MailX } from "lucide-react";
import { getProfile, getSessionUser } from "@/server/auth";
import { getInvitationPreview } from "@/server/services/team";
import { isInviteToken, maskEmail, sameEmail } from "@/lib/validation/team";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { AcceptButton, SwitchAccountButton } from "./accept-buttons";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("team.accept");
  return { title: t("metaTitle"), robots: { index: false, follow: false } };
}

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const user = await getSessionUser();
  if (!user) redirect(isInviteToken(token) ? `/login?next=${encodeURIComponent(`/invite/${token}`)}` : "/login");

  const t = await getTranslations("team.accept");
  const tr = await getTranslations("statuses.role");
  const [profile, invitation] = await Promise.all([getProfile(), getInvitationPreview(token)]);
  const email = profile?.email ?? user.email;

  const problem = !invitation
    ? t("notFound")
    : invitation.state === "expired"
      ? t("expired")
      : invitation.state === "revoked"
        ? t("revoked")
        : invitation.state === "accepted"
          ? t("accepted")
          : null;
  const mismatch = Boolean(invitation && !problem && !sameEmail(invitation.email, email));

  return (
    <Card className="flex flex-col gap-5 p-6 sm:p-8">
      <span
        aria-hidden
        className={
          problem || mismatch
            ? "flex size-12 items-center justify-center rounded-full bg-warning-soft text-warning-text [&_svg]:size-6"
            : "flex size-12 items-center justify-center rounded-full bg-primary-soft text-primary [&_svg]:size-6"
        }
      >
        {problem || mismatch ? <MailX /> : <MailCheck />}
      </span>
      {invitation && !problem ? (
        <>
          <div className="flex flex-col gap-2">
            <h1 className="text-xl font-bold tracking-tight">{t("title")}</h1>
            <p>{t("body", { business: invitation.businessName, role: tr(invitation.role) })}</p>
          </div>
          <div className="flex flex-col gap-1 rounded-md bg-surface-2 px-4 py-3 text-sm text-muted">
            <p>{t("sentTo", { email: maskEmail(invitation.email) })}</p>
            <p>{t("signedInAs", { email })}</p>
          </div>
          {mismatch ? (
            <>
              <p className="rounded-md bg-warning-soft px-3 py-2 text-sm text-warning-text" role="alert">
                {t("emailMismatch")}
              </p>
              <SwitchAccountButton token={token} variant="primary" />
            </>
          ) : (
            <AcceptButton token={token} />
          )}
        </>
      ) : (
        <>
          <h1 className="text-xl font-bold tracking-tight">{t("metaTitle")}</h1>
          <p role="alert">{problem}</p>
          <Button asChild variant="outline" className="w-full">
            <Link href="/app/dashboard">{t("goToApp")}</Link>
          </Button>
        </>
      )}
    </Card>
  );
}
