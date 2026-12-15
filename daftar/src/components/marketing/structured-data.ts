import { toDecimalString } from "@/lib/money";
import { planName, type PublicPlan } from "./plan-catalog";

interface StructuredDataInput {
  baseUrl: string;
  locale: string;
  description: string;
  plans: readonly PublicPlan[];
}

/**
 * JSON-LD for the home page: the product (SoftwareApplication with one Offer per plan, prices from the
 * same plan data as the pricing table) and the organization. No ratings, reviews or social profiles.
 */
export function buildStructuredData({ baseUrl, locale, description, plans }: StructuredDataInput) {
  const name = locale === "en" ? "Daftar" : "دفتر";
  const alternateName = locale === "en" ? "دفتر" : "Daftar";
  const orgId = `${baseUrl}/#organization`;
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": orgId,
        name,
        alternateName,
        url: baseUrl,
        logo: `${baseUrl}/icons/icon-512.png`,
      },
      {
        "@type": "SoftwareApplication",
        name,
        alternateName,
        url: baseUrl,
        description,
        applicationCategory: "BusinessApplication",
        operatingSystem: "Web",
        inLanguage: ["ar", "en"],
        publisher: { "@id": orgId },
        offers: plans.map((plan) => ({
          "@type": "Offer",
          name: planName(plan, locale),
          price: toDecimalString(plan.priceMonthlyMinor, plan.currency),
          priceCurrency: plan.currency,
          url: `${baseUrl}/pricing`,
          ...(plan.priceMonthlyMinor > 0
            ? {
                priceSpecification: [
                  {
                    "@type": "UnitPriceSpecification",
                    price: toDecimalString(plan.priceMonthlyMinor, plan.currency),
                    priceCurrency: plan.currency,
                    billingDuration: "P1M",
                  },
                  {
                    "@type": "UnitPriceSpecification",
                    price: toDecimalString(plan.priceYearlyMinor, plan.currency),
                    priceCurrency: plan.currency,
                    billingDuration: "P1Y",
                  },
                ],
              }
            : {}),
        })),
      },
    ],
  };
}

/** Serializes JSON-LD safely for an inline <script> (no "</script>" breakout). */
export function jsonLdString(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
}
