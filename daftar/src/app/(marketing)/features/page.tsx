import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { FeatureExtras, FeatureGrid, FinalCta } from "@/components/marketing/sections";
import { Container, SectionHeading } from "@/components/marketing/section";
import { marketingMetadata } from "@/components/marketing/seo";

export function generateMetadata(): Promise<Metadata> {
  return marketingMetadata("features", "/features");
}

export default async function FeaturesPage() {
  const t = await getTranslations("landing");
  return (
    <>
      <Container className="py-12 sm:py-16">
        <SectionHeading
          as="h1"
          id="features-title"
          eyebrow={t("features.eyebrow")}
          title={t("pages.features.heading")}
          subtitle={t("pages.features.intro")}
        />
        <div className="mt-12">
          <FeatureGrid headingLevel="h2" />
        </div>
        <FeatureExtras headingLevel="h2" />
      </Container>
      <FinalCta />
    </>
  );
}
