import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { can, requireBusiness } from "@/server/context";
import { getStorefrontAdmin, STOREFRONT_FEATURE, storefrontAvailable } from "@/server/services/storefront";
import { PageHeader } from "@/components/ui/page-header";
import { UpgradePrompt } from "@/components/app/upgrade-prompt";
import { StorefrontForm } from "./_components/storefront-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("publicPages.storefrontAdmin");
  return { title: t("title") };
}

export default async function StorefrontPage() {
  const ctx = await requireBusiness("business.manage");
  const t = await getTranslations("publicPages.storefrontAdmin");
  if (!storefrontAvailable(ctx.entitlements)) {
    return (
      <div className="mx-auto max-w-3xl">
        <PageHeader title={t("title")} description={t("description")} />
        <UpgradePrompt feature={STOREFRONT_FEATURE} description={t("locked")} canManageBilling={can(ctx, "billing.manage")} />
      </div>
    );
  }
  const data = await getStorefrontAdmin(ctx);
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={t("title")} description={t("description")} />
      <StorefrontForm url={data.url} currency={ctx.business.currency} initial={data.settings} products={data.products} />
    </div>
  );
}
