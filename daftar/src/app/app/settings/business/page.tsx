import { getTranslations } from "next-intl/server";
import { requireBusiness } from "@/server/context";
import { getBusinessSettings } from "@/server/services/settings";
import { COUNTRY_CODES } from "@/lib/validation/onboarding";
import { BusinessForm } from "../_components/business-form";
import { LogoCard } from "../_components/logo-card";

export default async function BusinessSettingsPage() {
  const ctx = await requireBusiness("business.manage");
  const { business } = await getBusinessSettings(ctx);
  const tc = await getTranslations("onboarding.countries");
  const countryLabel = (COUNTRY_CODES as readonly string[]).includes(business.country)
    ? tc(business.country as (typeof COUNTRY_CODES)[number])
    : business.country;
  const initial = {
    name: business.name,
    slug: business.slug,
    category: business.category,
    channels: business.channels,
    phone: business.phone ?? "",
    instagram: business.instagram ?? "",
    address: business.address ?? "",
    orderPrefix: business.orderPrefix,
  };
  return (
    <div className="flex flex-col gap-5">
      <BusinessForm
        // Remount with the saved (normalised) values after a save.
        key={JSON.stringify(initial)}
        initial={initial}
        country={business.country}
        countryLabel={countryLabel}
        currency={business.currency}
        timezone={business.timezone}
        year={new Date().getFullYear()}
      />
      <LogoCard logoUrl={business.logoUrl} businessName={business.name} />
    </div>
  );
}
