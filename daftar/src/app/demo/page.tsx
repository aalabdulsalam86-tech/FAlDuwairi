import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { CirclePlay, FlaskConical } from "lucide-react";
import { openDemoAction } from "@/app/actions/demo";
import { getSessionUser } from "@/server/auth";
import { env } from "@/server/env";
import { Button } from "@/components/ui/button";
import { CheckList, Container, SectionHeading } from "@/components/marketing/section";
import { SubmitButton } from "@/components/marketing/submit-button";
import { landingContent } from "@/components/marketing/content";
import { marketingMetadata } from "@/components/marketing/seo";

export function generateMetadata(): Promise<Metadata> {
  return marketingMetadata("demo", "/demo");
}

function demoEnabled(): boolean {
  try {
    return env().DEMO_ENABLED;
  } catch {
    return process.env.DEMO_ENABLED !== "false";
  }
}

/** Entry to the fictional demo business: signed-in users open it, everyone else is sent to sign up first. */
export default async function DemoPage() {
  const [t, content, user] = await Promise.all([
    getTranslations("landing.demo"),
    landingContent(),
    getSessionUser().catch(() => null),
  ]);
  const enabled = demoEnabled();
  return (
    <Container className="max-w-4xl py-12 sm:py-16">
      <SectionHeading as="h1" id="demo-title" eyebrow={t("eyebrow")} title={t("heading")} subtitle={t("intro")} />
      <div className="mt-10 grid gap-6 md:grid-cols-2">
        <div className="rounded-2xl border border-border bg-surface p-6">
          <span className="flex size-11 items-center justify-center rounded-lg bg-secondary-soft text-secondary-foreground">
            <FlaskConical aria-hidden className="size-5" />
          </span>
          <CheckList items={content.demo.points} className="mt-5 [&_li]:text-base" />
        </div>

        <section aria-labelledby="demo-action-title" className="flex flex-col rounded-2xl border border-primary/20 bg-primary-soft p-6 text-primary-soft-foreground">
          {!enabled ? (
            <>
              <h2 id="demo-action-title" className="text-xl font-bold">
                {t("eyebrow")}
              </h2>
              <p role="status" className="mt-2 flex-1">
                {t("unavailable")}
              </p>
              <Button asChild size="lg" className="mt-6">
                <Link href="/register">{t("register")}</Link>
              </Button>
            </>
          ) : user ? (
            <>
              <h2 id="demo-action-title" className="text-xl font-bold">
                {t("signedInTitle")}
              </h2>
              <p className="mt-2 flex-1">{t("signedInBody")}</p>
              <form action={openDemoAction} className="mt-6">
                <SubmitButton size="lg" className="w-full" pendingLabel={t("opening")}>
                  <CirclePlay aria-hidden />
                  {t("open")}
                </SubmitButton>
              </form>
            </>
          ) : (
            <>
              <h2 id="demo-action-title" className="text-xl font-bold">
                {t("signedOutTitle")}
              </h2>
              <p className="mt-2 flex-1">{t("signedOutBody")}</p>
              <div className="mt-6 flex flex-col gap-3">
                <Button asChild size="lg">
                  <Link href="/register?next=/demo">{t("register")}</Link>
                </Button>
                <Button asChild size="lg" variant="outline">
                  <Link href="/login?next=/demo">{t("login")}</Link>
                </Button>
              </div>
            </>
          )}
        </section>
      </div>
    </Container>
  );
}
