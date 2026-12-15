import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { LegalDocument } from "@/components/marketing/legal-document";
import { landingContent, type LegalSection } from "@/components/marketing/content";
import { marketingMetadata } from "@/components/marketing/seo";

export function generateMetadata(): Promise<Metadata> {
  return marketingMetadata("terms", "/terms");
}

export default async function TermsPage() {
  const [t, content] = await Promise.all([getTranslations("landing.pages.terms"), landingContent()]);
  return <LegalDocument title={t("title")} sections={content.legal.terms as readonly LegalSection[]} />;
}
