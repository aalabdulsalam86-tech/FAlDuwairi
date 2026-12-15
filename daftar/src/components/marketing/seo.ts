import "server-only";
import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";

export type MarketingPage = "home" | "features" | "pricing" | "about" | "faq" | "contact" | "privacy" | "terms" | "demo";

/** Per-page metadata in the visitor's language: title, description, canonical, Open Graph and Twitter card. */
export async function marketingMetadata(page: MarketingPage, path: string): Promise<Metadata> {
  const locale = await getLocale();
  const t = await getTranslations("landing");
  const brand = locale === "en" ? "Daftar" : "دفتر";
  const title = page === "home" ? t("meta.title") : t(`pages.${page}.title`);
  const description = page === "home" ? t("meta.description") : t(`pages.${page}.description`);
  const fullTitle = page === "home" ? title : `${title} · ${brand}`;
  const image = { url: locale === "en" ? "/icons/og-en.png" : "/icons/og.png", width: 1200, height: 630, alt: t("og.alt") };
  return {
    title: page === "home" ? { absolute: title } : title,
    description,
    alternates: { canonical: path },
    openGraph: {
      type: "website",
      siteName: "Daftar · دفتر",
      title: fullTitle,
      description,
      url: path,
      locale: locale === "en" ? "en_US" : "ar_KW",
      alternateLocale: locale === "en" ? "ar_KW" : "en_US",
      images: [image],
    },
    twitter: { card: "summary_large_image", title: fullTitle, description, images: [image] },
  };
}
