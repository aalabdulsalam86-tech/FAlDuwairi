import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PlanComparison, PricingPlans, TrialNote } from "@/components/marketing/pricing";
import { FaqList } from "@/components/marketing/faq-list";
import { FinalCta } from "@/components/marketing/sections";
import { Container, SectionHeading } from "@/components/marketing/section";
import { landingContent } from "@/components/marketing/content";
import { getPublicPlans } from "@/components/marketing/plans";
import { marketingMetadata } from "@/components/marketing/seo";

export function generateMetadata(): Promise<Metadata> {
  return marketingMetadata("pricing", "/pricing");
}

export default async function PricingPage() {
  const [t, plans, content] = await Promise.all([getTranslations("landing.pricing"), getPublicPlans(), landingContent()]);
  return (
    <>
      <Container className="py-12 sm:py-16">
        <SectionHeading as="h1" id="pricing-title" eyebrow={t("eyebrow")} title={t("title")} subtitle={t("subtitle")} />
        <div className="mt-10">
          <PricingPlans plans={plans} />
        </div>

        <div className="mx-auto mt-12 max-w-3xl">
          <TrialNote />
        </div>

        <section aria-labelledby="compare-title" id="compare" className="mt-16 scroll-mt-24">
          <h2 id="compare-title" className="text-2xl font-bold">
            {t("compare.title")}
          </h2>
          <div className="mt-6">
            <PlanComparison plans={plans} />
          </div>
        </section>

        <section aria-labelledby="billing-faq-title" className="mx-auto mt-16 max-w-3xl">
          <h2 id="billing-faq-title" className="text-2xl font-bold">
            {t("billingFaqTitle")}
          </h2>
          <FaqList items={content.pricing.billingFaq} className="mt-6" />
        </section>
      </Container>
      <FinalCta />
    </>
  );
}
