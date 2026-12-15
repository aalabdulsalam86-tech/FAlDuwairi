import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ArrowRight } from "lucide-react";
import { can, requireBusiness } from "@/server/context";
import { canSeeCosts } from "@/server/services/orders";
import { getProduct, listCategories } from "@/server/services/products";
import { getInventorySettings } from "@/server/services/inventory";
import { hasFeature } from "@/lib/entitlements";
import { PageHeader } from "@/components/ui/page-header";
import { ProductForm } from "../../_components/product-form";
import { valuesFromProduct } from "../../_components/form-values";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("products");
  return { title: t("form.editTitle") };
}

export default async function EditProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireBusiness("products.write");
  const [product, categories, settings] = await Promise.all([getProduct(ctx, id), listCategories(ctx), getInventorySettings(ctx)]);
  if (!product) notFound();
  const t = await getTranslations("products");
  const currency = ctx.business.currency;
  const hasStock = product.stockQuantity !== 0 || product.variants.some((v) => v.stockQuantity !== 0);

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title={t("form.editTitle")}
        description={product.nameAr}
        back={
          <Link
            href={`/app/products/${product.id}`}
            className="mb-1 inline-flex min-h-11 items-center gap-1 text-sm text-muted hover:text-foreground"
          >
            <ArrowRight className="size-4 ltr:rotate-180" />
            {t("detail.backToProduct")}
          </Link>
        }
      />
      <ProductForm
        mode="edit"
        productId={product.id}
        initial={valuesFromProduct(product, currency)}
        currency={currency}
        categories={categories.map((c) => ({ id: c.id, name: c.name }))}
        initialImageUrl={product.imageUrl}
        canSeeCosts={canSeeCosts(ctx)}
        canSetStock={can(ctx, "inventory.write")}
        inventoryFeature={hasFeature(ctx.entitlements, "inventory")}
        inventoryEnabled={settings.enabled}
        hasStock={hasStock}
        canManageBilling={can(ctx, "billing.manage")}
      />
    </div>
  );
}
