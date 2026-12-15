import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { LegalDocument } from "@/components/marketing/legal-document";
import { landingContent, type LegalSection } from "@/components/marketing/content";
import { marketingMetadata } from "@/components/marketing/seo";

export function generateMetadata(): Promise<Metadata> {
  return marketingMetadata("privacy", "/privacy");
}

export default async function PrivacyPage() {
  const [t, content] = await Promise.all([getTranslations("landing.pages.privacy"), landingContent()]);
  return <LegalDocument title={t("title")} sections={content.legal.privacy as readonly LegalSection[]} />;
}
