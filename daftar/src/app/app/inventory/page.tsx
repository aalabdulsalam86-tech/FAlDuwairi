import type { Metadata } from "next";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Boxes, History, PackageSearch, Warehouse } from "lucide-react";
import { can, requireBusiness, type BusinessContext } from "@/server/context";
import { getInventorySettings, listMovements, listStockLevels, listTrackedProducts, type StockRow } from "@/server/services/inventory";
import { hasFeature } from "@/lib/entitlements";
import { formatDateTime, formatNumber } from "@/lib/format";
import { isIsoDate } from "@/lib/finance/period";
import { MOVEMENT_REASONS } from "@/lib/validation/product";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Money } from "@/components/app/money";
import { Pagination } from "@/components/app/pagination";
import { SearchBox } from "@/components/app/search-box";
import { FilterSelect } from "@/components/app/filter-select";
import { UpgradePrompt } from "@/components/app/upgrade-prompt";
import { AdjustStockButton, type AdjustableProduct } from "./_components/adjust-stock";
import { DateFilter } from "./_components/date-filter";
import { InventorySettings } from "./_components/inventory-settings";
import { MovementDelta } from "./_components/movement-delta";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("inventory");
  return { title: t("title") };
}

type SP = Record<string, string | string[] | undefined>;
const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

export default async function InventoryPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const ctx = await requireBusiness("inventory.read");
  const t = await getTranslations("inventory");
  const locale = await getLocale();
  const canManage = can(ctx, "business.manage");

  if (!hasFeature(ctx.entitlements, "inventory")) {
    return (
      <div>
        <PageHeader title={t("title")} />
        <UpgradePrompt feature="inventory" description={t("locked")} canManageBilling={can(ctx, "billing.manage")} />
      </div>
    );
  }

  const settings = await getInventorySettings(ctx);
  if (!settings.enabled) {
    return (
      <div className="mx-auto max-w-2xl">
        <PageHeader title={t("title")} />
        <Card>
          <CardContent className="flex flex-col gap-4 py-6">
            <div className="flex items-start gap-3">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary">
                <Warehouse className="size-5" />
              </span>
              <div>
                <h2 className="font-semibold">{t("off.title")}</h2>
                <p className="mt-1 text-sm text-muted">{t("off.description")}</p>
              </div>
            </div>
            <ul className="list-disc ps-5 text-sm text-muted">
              <li>{t("off.point1")}</li>
              <li>{t("off.point2")}</li>
              <li>{t("off.point3")}</li>
            </ul>
            {canManage ? (
              <InventorySettings enabled={false} deductOn={settings.deductOn} />
            ) : (
              <p className="text-sm font-medium">{t("off.askOwner")}</p>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  const tab = str(sp.tab) === "movements" ? "movements" : "stock";
  const canAdjust = can(ctx, "inventory.write");
  const tracked = await listTrackedProducts(ctx);
  const adjustable: AdjustableProduct[] = tracked.map((p) => ({
    id: p.id,
    name: displayName(p, locale),
    stock: p.stock,
    variants: p.variants,
  }));
  const tabHref = (to: "stock" | "movements") => (to === "stock" ? "/app/inventory" : "/app/inventory?tab=movements");

  return (
    <div>
      <PageHeader
        title={t("title")}
        description={t(settings.deductOn === "completed" ? "deductsOnCompleted" : "deductsOnConfirmed")}
        actions={canAdjust && adjustable.length > 0 ? <AdjustStockButton products={adjustable} variant="primary" /> : null}
      />

      <nav aria-label={t("title")} className="mb-4 flex gap-1 rounded-lg bg-surface-2 p-1 sm:inline-flex">
        {(["stock", "movements"] as const).map((k) => (
          <Link
            key={k}
            href={tabHref(k)}
            aria-current={tab === k ? "page" : undefined}
            className={cn(
              "flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-md px-4 text-sm font-medium sm:flex-none",
              tab === k ? "bg-surface text-foreground shadow-sm" : "text-muted",
            )}
          >
            {k === "stock" ? <Boxes className="size-4" aria-hidden /> : <History className="size-4" aria-hidden />}
            {t(`tabs.${k}`)}
          </Link>
        ))}
      </nav>

      {tab === "stock" ? (
        <StockTab ctx={ctx} sp={sp} locale={locale} adjustable={adjustable} canAdjust={canAdjust} />
      ) : (
        <MovementsTab
          ctx={ctx}
          sp={sp}
          locale={locale}
          productOptions={tracked.map((p) => ({ value: p.id, label: displayName(p, locale) }))}
        />
      )}

      {canManage ? (
        <Card className="mt-6">
          <CardHeader>
            <div>
              <CardTitle>{t("settings.title")}</CardTitle>
              <CardDescription className="mt-1">{t("settings.description")}</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <InventorySettings enabled={settings.enabled} deductOn={settings.deductOn} />
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

function displayName(r: { nameAr: string | null; nameEn: string | null }, locale: string): string {
  return locale === "en" && r.nameEn ? r.nameEn : (r.nameAr ?? "—");
}

async function StockTab({
  ctx,
  sp,
  locale,
  adjustable,
  canAdjust,
}: {
  ctx: BusinessContext;
  sp: SP;
  locale: string;
  adjustable: AdjustableProduct[];
  canAdjust: boolean;
}) {
  const t = await getTranslations("inventory");
  const tc = await getTranslations("common");
  const { page: result, summary } = await listStockLevels(ctx, { q: str(sp.q), level: str(sp.level), page: str(sp.page) });
  const currency = ctx.business.currency;
  const filtered = Boolean(str(sp.q) || str(sp.level));
  const rowName = (r: StockRow) => displayName(r, locale);
  const adjustButton = (r: StockRow) =>
    canAdjust ? (
      <AdjustStockButton
        products={adjustable}
        productId={r.productId}
        variantId={r.variantId}
        iconOnly
        variant="ghost"
        label={t("adjust.buttonFor", { name: r.variantName ? `${rowName(r)} — ${r.variantName}` : rowName(r) })}
      />
    ) : null;
  const levelBadge = (r: StockRow) =>
    r.isOut ? <Badge tone="danger">{t("level.out")}</Badge> : r.isLow ? <Badge tone="warning">{t("level.low")}</Badge> : null;

  return (
    <>
      <dl className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-lg border border-border bg-surface px-3 py-2.5">
          <dt className="text-xs text-muted">{t("summary.items")}</dt>
          <dd className="num mt-0.5 text-lg font-semibold">{formatNumber(summary.items, locale)}</dd>
        </div>
        <Link href="/app/inventory?level=low" className="rounded-lg border border-border bg-surface px-3 py-2.5 hover:border-warning/50">
          <dt className="text-xs text-muted">{t("summary.low")}</dt>
          <dd className={cn("num mt-0.5 text-lg font-semibold", summary.low > 0 && "text-warning-text")}>
            {formatNumber(summary.low, locale)}
          </dd>
        </Link>
        <Link href="/app/inventory?level=out" className="rounded-lg border border-border bg-surface px-3 py-2.5 hover:border-danger/50">
          <dt className="text-xs text-muted">{t("summary.out")}</dt>
          <dd className={cn("num mt-0.5 text-lg font-semibold", summary.out > 0 && "text-danger-text")}>
            {formatNumber(summary.out, locale)}
          </dd>
        </Link>
        {summary.valueMinor !== null ? (
          <div className="rounded-lg border border-border bg-surface px-3 py-2.5">
            <dt className="flex flex-wrap items-center gap-1 text-xs text-muted">
              {t("summary.value")}
              {summary.valueIncomplete ? <Badge tone="warning">{tc("estimated")}</Badge> : null}
            </dt>
            <dd className="mt-0.5 text-lg font-semibold">
              <Money minor={summary.valueMinor} currency={currency} locale={locale} />
            </dd>
          </div>
        ) : null}
      </dl>
      {summary.valueIncomplete ? <p className="-mt-2 mb-4 text-xs text-muted">{t("summary.valueIncomplete")}</p> : null}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SearchBox placeholder={t("searchPlaceholder")} className="w-full sm:w-72" />
        <FilterSelect
          param="level"
          label={t("level.label")}
          options={[
            { value: "", label: t("level.all") },
            { value: "low", label: t("level.lowOrOut") },
            { value: "out", label: t("level.out") },
          ]}
        />
        {filtered ? (
          <Link href="/app/inventory" className="inline-flex min-h-10 items-center px-2 text-sm text-primary hover:underline">
            {tc("clearFilters")}
          </Link>
        ) : null}
      </div>

      {result.rows.length === 0 ? (
        <Card>
          <EmptyState
            icon={<PackageSearch />}
            title={filtered ? t("noResults") : t("emptyTitle")}
            description={filtered ? t("noResultsHint") : t("emptyDescription")}
            action={
              !filtered && can(ctx, "products.read") ? (
                <Button asChild variant="outline">
                  <Link href="/app/products">{t("goToProducts")}</Link>
                </Button>
              ) : null
            }
          />
        </Card>
      ) : (
        <>
          <ul className="flex flex-col gap-2 md:hidden">
            {result.rows.map((r) => (
              <li
                key={`${r.productId}:${r.variantId ?? ""}`}
                className={cn(
                  "flex items-center gap-3 rounded-lg border bg-surface p-3",
                  r.isOut ? "border-danger/40" : r.isLow ? "border-warning/40" : "border-border",
                )}
              >
                <Link href={`/app/products/${r.productId}`} className="min-w-0 flex-1">
                  <p className="truncate font-medium">{rowName(r)}</p>
                  <p className="truncate text-xs text-muted">
                    {r.variantName ?? ""}
                    {r.sku ? (
                      <span className="num">
                        {r.variantName ? " · " : ""}
                        {r.sku}
                      </span>
                    ) : null}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                    {levelBadge(r)}
                    {r.valueMinor !== null ? (
                      <span className="text-muted">
                        {t("table.value")}: <Money minor={r.valueMinor} currency={currency} locale={locale} />
                      </span>
                    ) : null}
                  </div>
                </Link>
                <span className={cn("num text-xl font-bold", r.isOut ? "text-danger-text" : r.isLow ? "text-warning-text" : "")}>
                  {formatNumber(r.stock, locale)}
                </span>
                {adjustButton(r)}
              </li>
            ))}
          </ul>
          <Card className="hidden overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead className="border-b border-border text-xs text-muted">
                <tr>
                  <th scope="col" className="px-4 py-3 text-start font-medium">
                    {t("table.product")}
                  </th>
                  <th scope="col" className="px-4 py-3 text-start font-medium">
                    {t("table.option")}
                  </th>
                  <th scope="col" className="px-4 py-3 text-end font-medium">
                    {t("table.stock")}
                  </th>
                  <th scope="col" className="px-4 py-3 text-end font-medium">
                    {t("table.threshold")}
                  </th>
                  {summary.valueMinor !== null ? (
                    <th scope="col" className="px-4 py-3 text-end font-medium">
                      {t("table.unitCost")}
                    </th>
                  ) : null}
                  {summary.valueMinor !== null ? (
                    <th scope="col" className="px-4 py-3 text-end font-medium">
                      {t("table.value")}
                    </th>
                  ) : null}
                  {canAdjust ? (
                    <th scope="col" className="px-4 py-3">
                      <span className="sr-only">{tc("actions")}</span>
                    </th>
                  ) : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {result.rows.map((r) => (
                  <tr
                    key={`${r.productId}:${r.variantId ?? ""}`}
                    className={cn(r.isOut ? "bg-danger-soft/40" : r.isLow ? "bg-warning-soft/40" : "hover:bg-surface-2/60")}
                  >
                    <td className="px-4 py-2.5">
                      <Link href={`/app/products/${r.productId}`} className="font-medium text-primary hover:underline">
                        {rowName(r)}
                      </Link>
                      {!r.isActive ? <span className="ms-2 text-xs text-muted">{t("archived")}</span> : null}
                      {r.sku ? <div className="num text-xs text-muted">{r.sku}</div> : null}
                    </td>
                    <td className="px-4 py-2.5 text-muted">{r.variantName ?? "—"}</td>
                    <td className="px-4 py-2.5 text-end">
                      <span className="inline-flex items-center gap-2">
                        {levelBadge(r)}
                        <span className="num font-semibold">{formatNumber(r.stock, locale)}</span>
                      </span>
                    </td>
                    <td className="num px-4 py-2.5 text-end text-muted">
                      {r.threshold === null ? "—" : formatNumber(r.threshold, locale)}
                    </td>
                    {summary.valueMinor !== null ? (
                      <td className="px-4 py-2.5 text-end">
                        {r.unitCostMinor === null ? (
                          <span className="text-xs text-warning-text">{tc("unknownCost")}</span>
                        ) : (
                          <Money minor={r.unitCostMinor} currency={currency} locale={locale} />
                        )}
                      </td>
                    ) : null}
                    {summary.valueMinor !== null ? (
                      <td className="px-4 py-2.5 text-end">
                        <Money minor={r.valueMinor} currency={currency} locale={locale} />
                      </td>
                    ) : null}
                    {canAdjust ? <td className="px-2 py-1 text-end">{adjustButton(r)}</td> : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <Pagination page={result.page} pages={result.pages} basePath="/app/inventory" params={sp} />
        </>
      )}
    </>
  );
}

async function MovementsTab({
  ctx,
  sp,
  locale,
  productOptions,
}: {
  ctx: BusinessContext;
  sp: SP;
  locale: string;
  productOptions: { value: string; label: string }[];
}) {
  const t = await getTranslations("inventory");
  const tc = await getTranslations("common");
  const from = str(sp.from);
  const to = str(sp.to);
  const result = await listMovements(ctx, {
    productId: str(sp.product),
    reason: str(sp.reason),
    from: from && isIsoDate(from) ? from : undefined,
    to: to && isIsoDate(to) ? to : undefined,
    page: str(sp.page),
  });
  const filtered = Boolean(str(sp.product) || str(sp.reason) || from || to);
  const tz = ctx.business.timezone;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <FilterSelect
          param="product"
          label={t("movements.product")}
          options={[{ value: "", label: t("movements.allProducts") }, ...productOptions]}
        />
        <FilterSelect
          param="reason"
          label={t("movements.reason")}
          options={[
            { value: "", label: t("movements.allReasons") },
            ...MOVEMENT_REASONS.map((r) => ({ value: r, label: t(`reasons.${r}`) })),
          ]}
        />
        <DateFilter />
        {filtered ? (
          <Link href="/app/inventory?tab=movements" className="inline-flex min-h-10 items-center px-2 text-sm text-primary hover:underline">
            {tc("clearFilters")}
          </Link>
        ) : null}
      </div>

      {result.rows.length === 0 ? (
        <Card>
          <EmptyState
            icon={<History />}
            title={filtered ? t("noResults") : t("movements.empty")}
            description={filtered ? t("noResultsHint") : t("movements.emptyHint")}
          />
        </Card>
      ) : (
        <>
          <Card>
            <ul className="divide-y divide-border">
              {result.rows.map((m) => (
                <li key={m.id} className="flex items-start gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <Link href={`/app/products/${m.productId}`} className="font-medium hover:underline">
                        {displayName(m, locale)}
                      </Link>
                      {m.variantName ? <span className="text-sm text-muted">{m.variantName}</span> : null}
                    </p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                      <Badge tone={m.quantityDelta > 0 ? "success" : "neutral"}>{t(`reasons.${m.reason}` as never)}</Badge>
                      {m.orderId ? (
                        m.orderNumber ? (
                          <Link href={`/app/orders/${m.orderId}`} className="num text-primary hover:underline">
                            {t("movements.order", { number: m.orderNumber })}
                          </Link>
                        ) : (
                          <span className="text-muted">{t("movements.orderHidden")}</span>
                        )
                      ) : null}
                      {m.note ? <span className="text-muted">“{m.note}”</span> : null}
                    </p>
                    <p className="mt-0.5 text-xs text-muted">
                      {formatDateTime(m.createdAt, locale, tz)}
                      {m.byName ? ` · ${m.byName}` : ""}
                    </p>
                  </div>
                  <MovementDelta delta={m.quantityDelta} locale={locale} className="text-lg" />
                </li>
              ))}
            </ul>
          </Card>
          <Pagination page={result.page} pages={result.pages} basePath="/app/inventory" params={sp} />
        </>
      )}
    </>
  );
}
