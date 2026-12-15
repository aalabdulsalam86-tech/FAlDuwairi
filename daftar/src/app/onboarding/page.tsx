import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { FlaskConical, LogOut } from "lucide-react";
import { getSessionState } from "@/server/auth";
import { env } from "@/server/env";
import { getOnboardingAccess } from "@/server/services/onboarding";
import { TRIAL_DAYS } from "@/lib/entitlements";
import { openDemoAction } from "@/app/actions/demo";
import { signOutAction } from "@/app/actions/session";
import { Wordmark } from "@/components/shell/logo";
import { LanguageSwitch } from "@/components/shell/language-switch";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { UpgradePrompt } from "@/components/app/upgrade-prompt";
import { OnboardingWizard } from "./_components/wizard";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("onboarding.meta");
  return { title: t("title"), robots: { index: false } };
}

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function OnboardingPage({ searchParams }: { searchParams: SearchParams }) {
  const state = await getSessionState();
  if (!state) redirect("/login?next=/onboarding");
  if (state.mfaRequired) redirect("/login/mfa?next=/onboarding");
  const user = state.user;

  const sp = await searchParams;
  const isNew = sp.new === "1";
  const demoFirst = sp.demo === "1";
  const access = await getOnboardingAccess(user);
  // Owners land here only to add another business (the app links /onboarding?new=1).
  if (access.ownedCount > 0 && !isNew) redirect("/app/dashboard");

  const locale = await getLocale();
  const t = await getTranslations("onboarding");
  const demoEnabled = env().DEMO_ENABLED;
  const showBackToApp = access.ownedCount > 0 || access.hasMemberships;
  const firstName = access.fullName?.trim().split(/\s+/)[0] ?? "";

  const demoCard = demoEnabled ? (
    <Card className={demoFirst ? "border-primary/40 bg-primary-soft/40" : undefined}>
      <CardHeader className="items-center">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-secondary-soft text-secondary-foreground" aria-hidden>
          <FlaskConical className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <CardTitle>{demoFirst ? t("demo.titleProminent") : t("demo.title")}</CardTitle>
          <CardDescription className="mt-1">{demoFirst ? t("demo.bodyProminent") : t("demo.body")}</CardDescription>
        </div>
      </CardHeader>
      <CardContent>
        <form action={openDemoAction}>
          <Button type="submit" variant={demoFirst ? "primary" : "outline"} className="w-full sm:w-auto">
            {t("demo.button")}
          </Button>
        </form>
      </CardContent>
    </Card>
  ) : null;

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="flex items-center justify-between gap-2 px-4 py-3 sm:px-6">
        <Link href={showBackToApp ? "/app/dashboard" : "/"} className="inline-flex min-h-11 items-center rounded-md" aria-label={showBackToApp ? t("shell.backToApp") : undefined}>
          <Wordmark locale={locale} />
        </Link>
        <div className="flex items-center gap-1">
          <LanguageSwitch />
          <form action={signOutAction.bind(null, "local")}>
            <Button type="submit" variant="ghost" size="sm" aria-label={t("shell.signOut")}>
              <LogOut className="rtl:-scale-x-100" />
              <span className="max-sm:sr-only">{t("shell.signOut")}</span>
            </Button>
          </form>
        </div>
      </header>

      <main id="main" className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-5 px-4 pb-12 pt-2 sm:pt-6">
        {!access.canCreate ? (
          <>
            <div>
              <h1 className="text-xl font-bold tracking-tight sm:text-2xl">{t("limit.title")}</h1>
            </div>
            <UpgradePrompt feature="multi_business" description={t("limit.body")} />
            <Button asChild variant="outline" className="self-center">
              <Link href="/app/dashboard">{t("limit.back")}</Link>
            </Button>
          </>
        ) : (
          <>
            <div>
              {firstName && !isNew ? <p className="text-sm text-muted">{t("intro.greeting", { name: firstName })}</p> : null}
              <h1 className="text-xl font-bold tracking-tight sm:text-2xl">{isNew ? t("intro.titleNew") : t("intro.title")}</h1>
              <p className="mt-1 text-sm text-muted">{t("intro.subtitle")}</p>
              {access.trialAvailable ? <p className="mt-2 text-sm font-medium text-success">{t("intro.trial", { days: TRIAL_DAYS })}</p> : null}
            </div>
            {demoFirst && !isNew ? demoCard : null}
            <OnboardingWizard
              userId={user.id}
              year={new Date().getFullYear()}
              trialDays={access.trialAvailable ? TRIAL_DAYS : null}
            />
            {!demoFirst && !isNew ? demoCard : null}
            {showBackToApp ? (
              <Button asChild variant="ghost" className="self-center">
                <Link href="/app/dashboard">{t("shell.backToApp")}</Link>
              </Button>
            ) : null}
          </>
        )}
      </main>
    </div>
  );
}
