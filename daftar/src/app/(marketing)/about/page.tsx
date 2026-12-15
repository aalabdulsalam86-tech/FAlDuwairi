import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { FinalCta } from "@/components/marketing/sections";
import { Container, SectionHeading } from "@/components/marketing/section";
import { landingContent } from "@/components/marketing/content";
import { marketingMetadata } from "@/components/marketing/seo";

export function generateMetadata(): Promise<Metadata> {
  return marketingMetadata("about", "/about");
}

export default async function AboutPage() {
  const [t, tn, content] = await Promise.all([getTranslations("landing.about"), getTranslations("landing.nav"), landingContent()]);
  return (
    <>
      <Container className="max-w-4xl py-12 sm:py-16">
        <SectionHeading as="h1" id="about-title" eyebrow={t("eyebrow")} title={t("heading")} />
        <p className="mx-auto mt-6 max-w-3xl text-pretty text-center text-lg leading-relaxed text-muted">{t("intro")}</p>

        <section aria-labelledby="mission-title" className="mt-14 rounded-2xl bg-primary px-6 py-10 text-center text-primary-foreground dark:bg-primary-soft dark:text-primary-soft-foreground sm:px-12">
          <h2 id="mission-title" className="text-sm font-semibold uppercase opacity-85">
            {t("missionTitle")}
          </h2>
          <p className="mx-auto mt-3 max-w-2xl text-balance text-xl font-bold leading-relaxed sm:text-2xl">{t("mission")}</p>
        </section>

        <section aria-labelledby="principles-title" className="mt-14">
          <h2 id="principles-title" className="text-center text-2xl font-bold sm:text-3xl">
            {t("principlesTitle")}
          </h2>
          <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {content.about.principles.map((p, i) => (
              <li key={p.title} className="rounded-xl border border-border bg-surface p-6">
                <span className="num flex size-9 items-center justify-center rounded-full bg-secondary-soft text-sm font-bold text-secondary-foreground">
                  {i + 1}
                </span>
                <h3 className="mt-3 text-lg font-bold">{p.title}</h3>
                <p className="mt-1.5 text-muted">{p.body}</p>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="about-contact" className="mt-14 rounded-xl border border-border bg-surface p-6 text-center">
          <h2 id="about-contact" className="text-xl font-bold">
            {t("contactTitle")}
          </h2>
          <p className="mt-1 text-muted">{t("contactBody")}</p>
          <Button asChild variant="outline" className="mt-4">
            <Link href="/contact">{tn("contact")}</Link>
          </Button>
        </section>
      </Container>
      <FinalCta />
    </>
  );
}
