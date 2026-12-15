import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ArrowRight } from "lucide-react";
import { can, requireBusiness } from "@/server/context";
import { canSeeCosts } from "@/server/services/orders";
import { listCategories, productLimitStatus } from "@/server/services/products";
import { getInventorySettings } from "@/server/services/inventory";
import { hasFeature } from "@/lib/entitlements";
import { PageHeader } from "@/components/ui/page-header";
import { UpgradePrompt } from "@/components/app/upgrade-prompt";
import { ProductForm } from "../_components/product-form";
import { blankProductValues } from "../_components/form-values";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("products");
  return { title: t("form.newTitle") };
}

export default async function NewProductPage() {
  const ctx = await requireBusiness("products.write");
  const t = await getTranslations("products");
  const [categories, limit, settings] = await Promise.all([listCategories(ctx), productLimitStatus(ctx), getInventorySettings(ctx)]);

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title={t("form.newTitle")}
        back={
          <Link href="/app/products" className="mb-1 inline-flex min-h-11 items-center gap-1 text-sm text-muted hover:text-foreground">
            <ArrowRight className="size-4 ltr:rotate-180" />
            {t("title")}
          </Link>
        }
      />
      {limit.reached ? (
        <UpgradePrompt
          description={t("errors.limitReachedCount", { limit: limit.limit ?? 0 })}
          canManageBilling={can(ctx, "billing.manage")}
        />
      ) : (
        <ProductForm
          mode="create"
          initial={blankProductValues()}
          currency={ctx.business.currency}
          categories={categories.map((c) => ({ id: c.id, name: c.name }))}
          initialImageUrl={null}
          canSeeCosts={canSeeCosts(ctx)}
          canSetStock={can(ctx, "inventory.write")}
          inventoryFeature={hasFeature(ctx.entitlements, "inventory")}
          inventoryEnabled={settings.enabled}
          hasStock={false}
          canManageBilling={can(ctx, "billing.manage")}
        />
      )}
    </div>
  );
}
