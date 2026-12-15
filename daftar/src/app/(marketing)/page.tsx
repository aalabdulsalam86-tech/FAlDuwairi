import type { Metadata } from "next";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Hero } from "@/components/marketing/hero";
import { Categories, DemoCta, Features, FinalCta, Problems, Security, Steps, Support } from "@/components/marketing/sections";
import { PricingPlans } from "@/components/marketing/pricing";
import { FaqList } from "@/components/marketing/faq-list";
import { Section, SectionHeading } from "@/components/marketing/section";
import { JsonLd } from "@/components/marketing/json-ld";
import { landingContent } from "@/components/marketing/content";
import { getPublicPlans } from "@/components/marketing/plans";
import { marketingMetadata } from "@/components/marketing/seo";
import { buildStructuredData } from "@/components/marketing/structured-data";
import { siteUrl } from "@/components/marketing/site";

export function generateMetadata(): Promise<Metadata> {
  return marketingMetadata("home", "/");
}

export default async function HomePage() {
  const [t, locale, plans, content] = await Promise.all([getTranslations("landing"), getLocale(), getPublicPlans(), landingContent()]);
  return (
    <>
      <JsonLd data={buildStructuredData({ baseUrl: siteUrl(), locale, description: t("meta.description"), plans })} />
      <Hero />
      <Problems />
      <Steps />
      <Features />
      <Categories />
      <DemoCta />

      <Section id="pricing" labelledBy="pricing-title" tone="surface">
        <SectionHeading id="pricing-title" eyebrow={t("pricing.eyebrow")} title={t("pricing.title")} subtitle={t("pricing.subtitle")} />
        <div className="mt-10">
          <PricingPlans plans={plans} />
        </div>
        <div className="mt-6 text-center">
          <Button asChild variant="link" className="min-h-11 text-base">
            <Link href="/pricing#compare">
              {t("pricing.seeAll")}
              <ArrowLeft aria-hidden className="ltr:rotate-180" />
            </Link>
          </Button>
        </div>
      </Section>

      <Section id="faq" labelledBy="faq-title">
        <SectionHeading id="faq-title" eyebrow={t("faq.eyebrow")} title={t("faq.title")} />
        <FaqList items={content.faq.general} className="mx-auto mt-10 max-w-3xl" />
        <div className="mt-6 text-center">
          <Button asChild variant="outline">
            <Link href="/faq">{t("faq.more")}</Link>
          </Button>
        </div>
      </Section>

      <Security />
      <Support />
      <FinalCta />
    </>
  );
}
