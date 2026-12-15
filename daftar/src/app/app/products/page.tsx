import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { LayoutGrid, List, Package, Plus, TriangleAlert } from "lucide-react";
import { can, requireBusiness } from "@/server/context";
import { canSeeCosts } from "@/server/services/orders";
import { listCategories, listProducts, productLimitStatus, PRODUCT_SORTS, type ProductListRow } from "@/server/services/products";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Money } from "@/components/app/money";
import { Pagination } from "@/components/app/pagination";
import { SearchBox } from "@/components/app/search-box";
import { FilterSelect } from "@/components/app/filter-select";
import { unitEconomics } from "@/lib/finance";
import { formatPercent } from "@/lib/format";
import { cn } from "@/lib/utils";
import { totalUnitCost } from "./_lib/pricing";
import { ProductThumb } from "./_components/product-thumb";
import { StockBadge } from "./_components/stock-badge";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("products");
  return { title: t("title") };
}

type SP = Record<string, string | string[] | undefined>;
const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

export default async function ProductsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const ctx = await requireBusiness("products.read");
  const canWrite = can(ctx, "products.write");
  if (str(sp.new) === "1" && canWrite) redirect("/app/products/new");

  const t = await getTranslations("products");
  const tc = await getTranslations("common");
  const locale = await getLocale();
  const view = str(sp.view) === "list" ? "list" : "grid";
  const sort = str(sp.sort);
  const [result, categories, limit] = await Promise.all([
    listProducts(ctx, {
      q: str(sp.q),
      category: str(sp.category),
      status: str(sp.status),
      stock: str(sp.stock),
      sort: sort && (PRODUCT_SORTS as readonly string[]).includes(sort) ? sort : undefined,
      page: str(sp.page),
    }),
    listCategories(ctx),
    canWrite ? productLimitStatus(ctx) : Promise.resolve(null),
  ]);
  const currency = ctx.business.currency;
  const showCosts = canSeeCosts(ctx);
  const filtered = Boolean(str(sp.q) || str(sp.category) || str(sp.status) || str(sp.stock));
  const name = (r: Pick<ProductListRow, "nameAr" | "nameEn">) => (locale === "en" && r.nameEn ? r.nameEn : r.nameAr);

  const viewHref = (v: "grid" | "list") => {
    const next = new URLSearchParams();
    for (const [k, val] of Object.entries(sp)) if (typeof val === "string" && k !== "view" && k !== "page") next.set(k, val);
    if (v === "list") next.set("view", "list");
    const qs = next.toString();
    return `/app/products${qs ? `?${qs}` : ""}`;
  };
  const margin = (r: ProductListRow) => unitEconomics(r.priceMinor, totalUnitCost(r.costMinor, r.packagingCostMinor)).marginPercent;
  const price = (r: ProductListRow, className?: string) =>
    r.minPriceMinor !== r.maxPriceMinor ? (
      <span className={cn("inline-flex flex-wrap items-baseline gap-1", className)}>
        <Money minor={r.minPriceMinor} currency={currency} locale={locale} />
        <span className="text-muted">–</span>
        <Money minor={r.maxPriceMinor} currency={currency} locale={locale} />
      </span>
    ) : (
      <Money minor={r.priceMinor} currency={currency} locale={locale} className={className} />
    );

  return (
    <div>
      <PageHeader
        title={t("title")}
        description={
          <>
            {tc("showing", { count: result.total })}
            {limit?.limit != null ? <span className="num"> · {t("list.limitUsage", { used: limit.used, limit: limit.limit })}</span> : null}
          </>
        }
        actions={
          <>
            <div className="flex rounded-md border border-border-strong p-0.5" role="group" aria-label={t("list.view")}>
              <Link
                href={viewHref("grid")}
                aria-current={view === "grid" ? "page" : undefined}
                className={cn(
                  "flex min-h-10 items-center gap-1.5 rounded px-3 text-sm",
                  view === "grid" ? "bg-primary-soft font-medium text-primary-soft-foreground" : "text-muted",
                )}
              >
                <LayoutGrid className="size-4" />
                {t("list.viewGrid")}
              </Link>
              <Link
                href={viewHref("list")}
                aria-current={view === "list" ? "page" : undefined}
                className={cn(
                  "hidden min-h-10 items-center gap-1.5 rounded px-3 text-sm md:flex",
                  view === "list" ? "bg-primary-soft font-medium text-primary-soft-foreground" : "text-muted",
                )}
              >
                <List className="size-4" />
                {t("list.viewList")}
              </Link>
            </div>
            {canWrite ? (
              <Button asChild>
                <Link href="/app/products/new">
                  <Plus />
                  {t("newProduct")}
                </Link>
              </Button>
            ) : null}
          </>
        }
      />

      {limit?.reached ? (
        <div
          role="status"
          className="mb-4 flex flex-wrap items-center gap-2 rounded-md border border-warning/30 bg-warning-soft px-3 py-2 text-sm text-warning-text"
        >
          <TriangleAlert className="size-4 shrink-0" />
          <span className="flex-1">{t("list.limitReached", { limit: limit.limit ?? 0 })}</span>
          {can(ctx, "billing.manage") ? (
            <Link href="/app/subscription" className="font-semibold underline underline-offset-4">
              {tc("upgrade")}
            </Link>
          ) : null}
        </div>
      ) : null}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SearchBox placeholder={t("list.searchPlaceholder")} className="w-full sm:w-72" />
        <FilterSelect
          param="status"
          label={tc("status")}
          options={[
            { value: "", label: t("list.statusActive") },
            { value: "archived", label: t("list.statusArchived") },
            { value: "all", label: t("list.statusAll") },
          ]}
        />
        {categories.length > 0 ? (
          <FilterSelect
            param="category"
            label={t("form.category")}
            options={[
              { value: "", label: t("list.allCategories") },
              ...categories.map((c) => ({ value: c.id, label: c.name })),
              { value: "none", label: t("form.noCategory") },
            ]}
          />
        ) : null}
        <FilterSelect
          param="stock"
          label={t("list.stockFilter")}
          options={[
            { value: "", label: t("list.allStock") },
            { value: "low", label: t("list.lowStock") },
            { value: "out", label: t("list.outOfStock") },
          ]}
        />
        <FilterSelect
          param="sort"
          label={t("list.sort")}
          options={[
            { value: "", label: t("list.sortName") },
            { value: "newest", label: t("list.sortNewest") },
            { value: "price_desc", label: t("list.sortPriceDesc") },
            { value: "price_asc", label: t("list.sortPriceAsc") },
          ]}
        />
        {filtered ? (
          <Link
            href={view === "list" ? "/app/products?view=list" : "/app/products"}
            className="inline-flex min-h-10 items-center px-2 text-sm text-primary hover:underline"
          >
            {tc("clearFilters")}
          </Link>
        ) : null}
      </div>

      {result.rows.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Package />}
            title={filtered ? t("list.noResults") : t("list.emptyTitle")}
            description={filtered ? t("list.noResultsHint") : t("list.emptyDescription")}
            action={
              !filtered && canWrite ? (
                <Button asChild>
                  <Link href="/app/products/new">
                    <Plus />
                    {t("newProduct")}
                  </Link>
                </Button>
              ) : null
            }
          />
        </Card>
      ) : (
        <>
          <ul className={cn("grid gap-2 sm:grid-cols-2 sm:gap-3 lg:grid-cols-3 xl:grid-cols-4", view === "list" && "md:hidden")}>
            {result.rows.map((r) => {
              const m = showCosts ? margin(r) : null;
              return (
                <li key={r.id}>
                  <Link
                    href={`/app/products/${r.id}`}
                    className="flex h-full gap-3 rounded-lg border border-border bg-surface p-2.5 shadow-[var(--shadow-card)] transition-colors hover:border-primary/40 sm:flex-col sm:gap-0 sm:overflow-hidden sm:p-0"
                  >
                    <ProductThumb
                      url={r.imageUrl}
                      alt={name(r)}
                      sizes="(min-width: 640px) 320px, 80px"
                      className={cn(
                        "size-20 shrink-0 rounded-md sm:aspect-[4/3] sm:size-auto sm:w-full sm:rounded-none",
                        !r.isActive && "opacity-60",
                      )}
                    />
                    <div className="flex min-w-0 flex-1 flex-col gap-1 sm:p-3">
                      <p className="line-clamp-2 font-medium leading-snug">{name(r)}</p>
                      <p className="truncate text-xs text-muted">
                        {r.categoryName ?? t(`types.${r.type}`)}
                        {r.sku ? <span className="num"> · {r.sku}</span> : null}
                      </p>
                      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                        {price(r, "font-semibold")}
                        {showCosts ? (
                          r.costMinor === null ? (
                            <span className="text-xs text-warning-text">{tc("unknownCost")}</span>
                          ) : (
                            <span className="text-xs text-muted">
                              {t("card.cost")} <Money minor={r.costMinor} currency={currency} locale={locale} />
                              {m !== null ? <span className="num"> · {t("card.margin", { value: formatPercent(m, locale) })}</span> : null}
                            </span>
                          )
                        ) : null}
                      </div>
                      <div className="mt-auto flex flex-wrap gap-1.5 pt-1">
                        {!r.isActive ? <Badge tone="neutral">{t("badges.archived")}</Badge> : null}
                        <StockBadge tracked={r.trackInventory} stock={r.stockTotal} isLow={r.isLow} isOut={r.isOut} />
                        {r.variantCount > 0 ? <Badge tone="info">{t("badges.options", { count: r.variantCount })}</Badge> : null}
                      </div>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
          {view === "list" ? (
            <Card className="hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead className="border-b border-border text-xs text-muted">
                  <tr>
                    <th scope="col" className="px-4 py-3 text-start font-medium">
                      {t("list.colProduct")}
                    </th>
                    <th scope="col" className="px-4 py-3 text-start font-medium">
                      {t("form.category")}
                    </th>
                    <th scope="col" className="px-4 py-3 text-end font-medium">
                      {t("form.price")}
                    </th>
                    {showCosts ? (
                      <th scope="col" className="px-4 py-3 text-end font-medium">
                        {t("form.cost")}
                      </th>
                    ) : null}
                    {showCosts ? (
                      <th scope="col" className="px-4 py-3 text-end font-medium">
                        {t("list.colMargin")}
                      </th>
                    ) : null}
                    <th scope="col" className="px-4 py-3 text-start font-medium">
                      {t("list.colStock")}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {result.rows.map((r) => {
                    const m = showCosts ? margin(r) : null;
                    return (
                      <tr key={r.id} className={cn("hover:bg-surface-2/60", !r.isActive && "text-muted")}>
                        <td className="px-4 py-2.5">
                          <Link href={`/app/products/${r.id}`} className="flex items-center gap-3">
                            <ProductThumb url={r.imageUrl} alt="" sizes="40px" className="size-10 shrink-0 rounded-md" />
                            <span className="min-w-0">
                              <span className="block max-w-72 truncate font-medium text-primary hover:underline">{name(r)}</span>
                              <span className="block text-xs text-muted">
                                {t(`types.${r.type}`)}
                                {r.sku ? <span className="num"> · {r.sku}</span> : null}
                                {!r.isActive ? ` · ${t("badges.archived")}` : ""}
                              </span>
                            </span>
                          </Link>
                        </td>
                        <td className="px-4 py-2.5">{r.categoryName ?? "—"}</td>
                        <td className="px-4 py-2.5 text-end">{price(r)}</td>
                        {showCosts ? (
                          <td className="px-4 py-2.5 text-end">
                            {r.costMinor === null ? (
                              <span className="text-xs text-warning-text">{tc("unknownCost")}</span>
                            ) : (
                              <Money minor={r.costMinor} currency={currency} locale={locale} />
                            )}
                          </td>
                        ) : null}
                        {showCosts ? <td className="num px-4 py-2.5 text-end">{formatPercent(m, locale)}</td> : null}
                        <td className="px-4 py-2.5">
                          {r.trackInventory ? (
                            <StockBadge tracked stock={r.stockTotal} isLow={r.isLow} isOut={r.isOut} />
                          ) : (
                            <span className="text-xs text-muted">{t("stock.notTracked")}</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </Card>
          ) : null}
          <Pagination page={result.page} pages={result.pages} basePath="/app/products" params={sp} />
        </>
      )}
    </div>
  );
}
