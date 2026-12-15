import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { ArrowRight, History } from "lucide-react";
import { can, requireBusiness } from "@/server/context";
import { getProduct } from "@/server/services/products";
import { getInventorySettings } from "@/server/services/inventory";
import { hasFeature } from "@/lib/entitlements";
import { unitEconomics } from "@/lib/finance";
import { formatDateTime, formatNumber, formatPercent } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Money } from "@/components/app/money";
import { AdjustStockButton } from "@/app/app/inventory/_components/adjust-stock";
import { MovementDelta } from "@/app/app/inventory/_components/movement-delta";
import { ProductThumb } from "../_components/product-thumb";
import { StockBadge } from "../_components/stock-badge";
import { totalUnitCost } from "../_lib/pricing";
import { ProductActions } from "./_components/product-actions";
import { VariantsPanel } from "./_components/variants-panel";
import { PriceCalculator } from "./_components/price-calculator";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("products");
  return { title: t("detail.title") };
}

export default async function ProductDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireBusiness("products.read");
  const product = await getProduct(ctx, id);
  if (!product) notFound();
  const t = await getTranslations("products");
  const ti = await getTranslations("inventory");
  const tc = await getTranslations("common");
  const locale = await getLocale();
  const currency = ctx.business.currency;
  const tz = ctx.business.timezone;
  const canWrite = can(ctx, "products.write");
  const showCosts = product.canSeeCosts;
  const settings = product.trackInventory ? await getInventorySettings(ctx) : null;
  const canAdjust = product.trackInventory && can(ctx, "inventory.write") && hasFeature(ctx.entitlements, "inventory");
  const displayName = locale === "en" && product.nameEn ? product.nameEn : product.nameAr;
  const secondaryName = locale === "en" && product.nameEn ? product.nameAr : product.nameEn;

  const activeVariants = product.variants.filter((v) => v.isActive);
  const stockTotal =
    activeVariants.length > 0 ? activeVariants.reduce((s, v) => s + v.stockQuantity, 0) + product.stockQuantity : product.stockQuantity;
  const stockMin = activeVariants.length > 0 ? Math.min(...activeVariants.map((v) => v.stockQuantity)) : product.stockQuantity;
  const isOut = product.trackInventory && stockTotal <= 0;
  const isLow = product.trackInventory && product.lowStockThreshold !== null && stockMin <= product.lowStockThreshold;
  const economics = unitEconomics(product.priceMinor, totalUnitCost(product.costMinor, product.packagingCostMinor));
  const adjustable = [
    {
      id: product.id,
      name: product.nameAr,
      stock: product.stockQuantity,
      variants: activeVariants.map((v) => ({ id: v.id, name: v.name, stock: v.stockQuantity })),
    },
  ];

  const info = (label: string, value: React.ReactNode) => (
    <div className="flex items-start justify-between gap-3 py-2 text-sm">
      <dt className="text-muted">{label}</dt>
      <dd className="text-end font-medium">{value}</dd>
    </div>
  );

  return (
    <div className="mx-auto max-w-6xl">
      <Link href="/app/products" className="mb-1 inline-flex min-h-11 items-center gap-1 text-sm text-muted hover:text-foreground">
        <ArrowRight className="size-4 ltr:rotate-180" />
        {t("title")}
      </Link>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex flex-wrap items-center gap-2 text-xl font-bold sm:text-2xl">
            {displayName}
            {!product.isActive ? <Badge tone="neutral">{t("badges.archived")}</Badge> : null}
            <StockBadge tracked={product.trackInventory} stock={stockTotal} isLow={isLow} isOut={isOut} />
          </h1>
          <p className="mt-1 text-sm text-muted">
            {secondaryName ? <span dir="auto">{secondaryName} · </span> : null}
            {t(`types.${product.type}`)}
            {product.categoryName ? ` · ${product.categoryName}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canAdjust ? <AdjustStockButton products={adjustable} productId={product.id} /> : null}
          {canWrite ? <ProductActions productId={product.id} isActive={product.isActive} /> : null}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-4">
          <Card>
            <CardContent className="grid gap-4 sm:grid-cols-[200px_minmax(0,1fr)]">
              <ProductThumb url={product.imageUrl} alt={displayName} sizes="200px" className="aspect-square w-full max-w-60 rounded-lg" />
              <dl className="divide-y divide-border">
                {info(t("form.price"), <Money minor={product.priceMinor} currency={currency} locale={locale} />)}
                {showCosts
                  ? info(
                      t("form.cost"),
                      product.costMinor === null ? (
                        <Badge tone="warning">{tc("unknownCost")}</Badge>
                      ) : (
                        <Money minor={product.costMinor} currency={currency} locale={locale} />
                      ),
                    )
                  : null}
                {showCosts && product.packagingCostMinor !== null
                  ? info(t("form.packagingCost"), <Money minor={product.packagingCostMinor} currency={currency} locale={locale} />)
                  : null}
                {showCosts && economics.grossProfitMinor !== null
                  ? info(
                      t("detail.profitPerUnit"),
                      <span className="flex flex-wrap items-baseline justify-end gap-x-2">
                        <Money minor={economics.grossProfitMinor} currency={currency} locale={locale} tone="auto" />
                        <span className="num text-xs text-muted">
                          {t("card.margin", { value: formatPercent(economics.marginPercent, locale) })}
                        </span>
                      </span>,
                    )
                  : null}
                {product.sku ? info(t("form.sku"), <span className="num">{product.sku}</span>) : null}
                {product.prepMinutes !== null
                  ? info(t("form.prepMinutes"), <span className="num">{tc("minutes", { count: product.prepMinutes })}</span>)
                  : null}
              </dl>
              {product.description ? <p className="whitespace-pre-line text-sm text-muted sm:col-span-2">{product.description}</p> : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div>
                <CardTitle>{t("variants.title")}</CardTitle>
                <CardDescription className="mt-1">{t("variants.description")}</CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <VariantsPanel
                productId={product.id}
                variants={product.variants}
                currency={currency}
                productPriceMinor={product.priceMinor}
                productCostMinor={product.costMinor}
                canWrite={canWrite}
                canSeeCosts={showCosts}
                tracked={product.trackInventory}
                canSetStock={can(ctx, "inventory.write")}
              />
            </CardContent>
          </Card>

          {showCosts ? (
            <Card>
              <CardHeader>
                <div>
                  <CardTitle>{t("calculator.title")}</CardTitle>
                  <CardDescription className="mt-1">{t("calculator.description")}</CardDescription>
                </div>
              </CardHeader>
              <CardContent>
                <PriceCalculator
                  productId={product.id}
                  currency={currency}
                  priceMinor={product.priceMinor}
                  costMinor={product.costMinor}
                  packagingMinor={product.packagingCostMinor}
                  canWrite={canWrite}
                />
              </CardContent>
            </Card>
          ) : null}
        </div>

        <div className="flex flex-col gap-4">
          {product.trackInventory ? (
            <Card>
              <CardHeader>
                <CardTitle>{t("detail.stockTitle")}</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                {settings && !settings.enabled ? (
                  <p className="rounded-md bg-info-soft px-3 py-2 text-sm text-info">{t("form.inventoryOff")}</p>
                ) : null}
                <dl className="divide-y divide-border">
                  {info(
                    t("detail.inStock"),
                    <span className={isOut ? "num text-danger-text" : "num"}>{formatNumber(stockTotal, locale)}</span>,
                  )}
                  {product.lowStockThreshold !== null
                    ? info(t("form.lowStockThreshold"), <span className="num">{formatNumber(product.lowStockThreshold, locale)}</span>)
                    : null}
                  {activeVariants.length > 0 && product.stockQuantity !== 0
                    ? info(t("detail.stockWithoutOption"), <span className="num">{formatNumber(product.stockQuantity, locale)}</span>)
                    : null}
                </dl>
                {can(ctx, "inventory.read") ? (
                  <div>
                    <h3 className="mb-1 text-sm font-semibold">{t("detail.recentMovements")}</h3>
                    {product.movements.length === 0 ? (
                      <p className="text-sm text-muted">{ti("movements.empty")}</p>
                    ) : (
                      <ul className="flex flex-col divide-y divide-border">
                        {product.movements.map((m) => (
                          <li key={m.id} className="flex items-start justify-between gap-3 py-2 text-sm">
                            <div className="min-w-0">
                              <p>
                                {ti(`reasons.${m.reason}` as never)}
                                {m.variantName ? <span className="text-muted"> · {m.variantName}</span> : null}
                                {m.orderId && m.orderNumber ? (
                                  <Link href={`/app/orders/${m.orderId}`} className="num ms-1 text-primary hover:underline">
                                    {m.orderNumber}
                                  </Link>
                                ) : null}
                              </p>
                              <p className="text-xs text-muted">
                                {formatDateTime(m.createdAt, locale, tz)}
                                {m.byName ? ` · ${m.byName}` : ""}
                              </p>
                            </div>
                            <MovementDelta delta={m.quantityDelta} locale={locale} />
                          </li>
                        ))}
                      </ul>
                    )}
                    <Link
                      href={`/app/inventory?tab=movements&product=${product.id}`}
                      className="mt-2 inline-flex min-h-11 items-center gap-1.5 text-sm text-primary hover:underline"
                    >
                      <History className="size-4" aria-hidden />
                      {t("detail.allMovements")}
                    </Link>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          ) : null}

          {product.performance ? (
            <Card>
              <CardHeader>
                <div>
                  <CardTitle>{t("performance.title")}</CardTitle>
                  <CardDescription className="mt-1">{t("performance.description", { days: product.performance.days })}</CardDescription>
                </div>
              </CardHeader>
              <CardContent>
                <dl className="grid grid-cols-2 gap-2">
                  <div className="rounded-md bg-surface-2 px-3 py-2">
                    <dt className="text-xs text-muted">{t("performance.units")}</dt>
                    <dd className="num mt-0.5 text-lg font-semibold">{formatNumber(product.performance.units, locale)}</dd>
                  </div>
                  <div className="rounded-md bg-surface-2 px-3 py-2">
                    <dt className="text-xs text-muted">{t("performance.orders")}</dt>
                    <dd className="num mt-0.5 text-lg font-semibold">{formatNumber(product.performance.orders, locale)}</dd>
                  </div>
                  {product.performance.revenueMinor !== null ? (
                    <div className="rounded-md bg-surface-2 px-3 py-2">
                      <dt className="text-xs text-muted">{t("performance.revenue")}</dt>
                      <dd className="mt-0.5 font-semibold">
                        <Money minor={product.performance.revenueMinor} currency={currency} locale={locale} />
                      </dd>
                    </div>
                  ) : null}
                  {product.performance.grossProfitMinor !== null ? (
                    <div className="rounded-md bg-surface-2 px-3 py-2">
                      <dt className="flex flex-wrap items-center gap-1 text-xs text-muted">
                        {t("performance.grossProfit")}
                        {product.performance.estimated ? <Badge tone="warning">{tc("estimated")}</Badge> : null}
                      </dt>
                      <dd className="mt-0.5 font-semibold">
                        <Money minor={product.performance.grossProfitMinor} currency={currency} locale={locale} tone="auto" />
                      </dd>
                    </div>
                  ) : null}
                </dl>
                {product.performance.revenueMinor !== null ? <p className="mt-2 text-xs text-muted">{t("performance.note")}</p> : null}
                {product.performance.estimated && product.performance.grossProfitMinor !== null ? (
                  <p className="mt-1 text-xs text-warning-text">{t("performance.estimatedNote")}</p>
                ) : null}
                <Link
                  href={`/app/orders?product=${product.id}`}
                  className="mt-2 inline-flex min-h-11 items-center text-sm text-primary hover:underline"
                >
                  {t("performance.viewOrders")}
                </Link>
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
