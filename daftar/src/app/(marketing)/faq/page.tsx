import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { FaqList } from "@/components/marketing/faq-list";
import { FinalCta } from "@/components/marketing/sections";
import { Container, SectionHeading } from "@/components/marketing/section";
import { landingContent } from "@/components/marketing/content";
import { marketingMetadata } from "@/components/marketing/seo";

export function generateMetadata(): Promise<Metadata> {
  return marketingMetadata("faq", "/faq");
}

const GROUPS = ["general", "orders", "money", "data", "billing"] as const;

export default async function FaqPage() {
  const [t, content] = await Promise.all([getTranslations("landing"), landingContent()]);
  const items = {
    general: content.faq.general,
    orders: content.faq.orders,
    money: content.faq.money,
    data: content.faq.data,
    billing: content.pricing.billingFaq,
  };
  return (
    <>
      <Container className="max-w-3xl py-12 sm:py-16">
        <SectionHeading as="h1" id="faq-title" eyebrow={t("faq.eyebrow")} title={t("faq.title")} />
        <nav aria-label={t("faq.title")} className="mt-8 flex flex-wrap justify-center gap-2">
          {GROUPS.map((g) => (
            <Link
              key={g}
              href={`#${g}`}
              className="inline-flex min-h-11 items-center rounded-full border border-border bg-surface px-4 text-sm font-medium hover:bg-surface-2"
            >
              {t(`faq.groups.${g}`)}
            </Link>
          ))}
        </nav>
        {GROUPS.map((g) => (
          <section key={g} id={g} aria-labelledby={`faq-${g}`} className="mt-12 scroll-mt-24">
            <h2 id={`faq-${g}`} className="text-xl font-bold">
              {t(`faq.groups.${g}`)}
            </h2>
            <FaqList items={items[g]} className="mt-4" />
          </section>
        ))}
        <p className="mt-12 text-center text-muted">
          {t("about.contactTitle")}{" "}
          <Link href="/contact" className="font-medium text-primary underline-offset-4 hover:underline">
            {t("nav.contact")}
          </Link>
        </p>
      </Container>
      <FinalCta />
    </>
  );
}
