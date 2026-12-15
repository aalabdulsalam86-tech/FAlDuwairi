import type { Metadata } from "next";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Users } from "lucide-react";
import { can, requireBusiness } from "@/server/context";
import {
  availableSegments,
  availableSorts,
  listCustomers,
  listTags,
  segmentCounts,
  type CustomerListRow,
  type CustomerSort,
} from "@/server/services/customers";
import { canSeeMoney } from "@/server/services/orders";
import { hasFeature } from "@/lib/entitlements";
import { formatDate, money as formatMoney } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { isSegment } from "@/lib/validation/customer";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Money } from "@/components/app/money";
import { Pagination } from "@/components/app/pagination";
import { SearchBox } from "@/components/app/search-box";
import { FilterSelect } from "@/components/app/filter-select";
import { CustomersToolbar } from "./_components/customers-toolbar";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("customers");
  return { title: t("title") };
}

type SP = Record<string, string | string[] | undefined>;
const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

const SORT_LABEL: Record<CustomerSort, "sortRecent" | "sortName" | "sortSpent" | "sortOutstanding" | "sortLastOrder"> = {
  recent: "sortRecent",
  name: "sortName",
  spent: "sortSpent",
  outstanding: "sortOutstanding",
  last_order: "sortLastOrder",
};

export default async function CustomersPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const ctx = await requireBusiness("customers.read");
  const t = await getTranslations("customers");
  const tc = await getTranslations("common");
  const locale = await getLocale();
  const currency = ctx.business.currency;
  const segment = str(sp.segment);
  const filters = { q: str(sp.q), segment, tag: str(sp.tag), sort: str(sp.sort), page: str(sp.page) };
  const segments = availableSegments(ctx);
  const [result, tags, counts] = await Promise.all([
    listCustomers(ctx, filters),
    listTags(ctx),
    segments.length ? segmentCounts(ctx) : Promise.resolve(null),
  ]);
  const money = canSeeMoney(ctx);
  const canWrite = can(ctx, "customers.write");
  const activeSegment = isSegment(segment) && segments.includes(segment) ? segment : null;
  const filtered = Boolean(str(sp.q) || activeSegment || str(sp.tag));

  const exportParams = new URLSearchParams();
  for (const k of ["q", "segment", "tag", "sort"] as const) {
    const v = str(sp[k]);
    if (v) exportParams.set(k, v);
  }
  const canExport = can(ctx, "data.export") && hasFeature(ctx.entitlements, "export");
  const exportHref = canExport ? `/app/customers/export${exportParams.size ? `?${exportParams.toString()}` : ""}` : null;

  const segmentHref = (s: string | null) => {
    const next = new URLSearchParams();
    for (const k of ["q", "tag", "sort"] as const) {
      const v = str(sp[k]);
      if (v) next.set(k, v);
    }
    if (s) next.set("segment", s);
    const qs = next.toString();
    return `/app/customers${qs ? `?${qs}` : ""}`;
  };

  return (
    <div>
      <PageHeader
        title={t("title")}
        description={tc("showing", { count: result.total })}
        actions={<CustomersToolbar canWrite={canWrite} canImport={canWrite && hasFeature(ctx.entitlements, "csv_import")} exportHref={exportHref} />}
      />

      {counts ? (
        <nav aria-label={t("list.segments")} className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
          {[null, ...segments].map((s) => {
            const active = activeSegment === s;
            const count = s ? counts[s] : counts.all;
            return (
              <Link
                key={s ?? "all"}
                href={segmentHref(s)}
                aria-current={active ? "true" : undefined}
                className={cn(
                  "flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm whitespace-nowrap",
                  active ? "border-primary bg-primary text-primary-foreground" : "border-border-strong bg-surface text-foreground hover:bg-surface-2",
                )}
              >
                {s ? t(`segments.${s}`) : t("list.allCustomers")}
                <span className={cn("num text-xs", active ? "opacity-80" : "text-muted")}>{count ?? 0}</span>
              </Link>
            );
          })}
        </nav>
      ) : null}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SearchBox placeholder={t("list.searchPlaceholder")} className="w-full sm:w-80" />
        {tags.length > 0 ? (
          <FilterSelect
            param="tag"
            label={t("list.tag")}
            options={[{ value: "", label: t("list.allTags") }, ...tags.map((tag) => ({ value: tag.id, label: `${tag.name} (${tag.count})` }))]}
          />
        ) : null}
        <FilterSelect
          param="sort"
          label={t("list.sort")}
          options={availableSorts(ctx).map((s) => ({ value: s === "recent" ? "" : s, label: t(`list.${SORT_LABEL[s]}`) }))}
        />
        {filtered ? (
          <Link href="/app/customers" className="inline-flex min-h-10 items-center px-2 text-sm text-primary hover:underline">
            {tc("clearFilters")}
          </Link>
        ) : null}
      </div>

      {result.rows.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Users />}
            title={filtered ? t("list.noResults") : t("list.emptyTitle")}
            description={filtered ? t("list.noResultsHint") : t("list.emptyDescription")}
          />
        </Card>
      ) : (
        <>
          <ul className="flex flex-col gap-2 md:hidden">
            {result.rows.map((r) => (
              <li key={r.id}>
                <CustomerCard row={r} currency={currency} locale={locale} money={money} />
              </li>
            ))}
          </ul>
          <Card className="hidden overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead className="border-b border-border text-xs text-muted">
                <tr>
                  <th scope="col" className="px-4 py-3 text-start font-medium">{t("list.colCustomer")}</th>
                  <th scope="col" className="px-4 py-3 text-start font-medium">{t("list.colPhone")}</th>
                  <th scope="col" className="px-4 py-3 text-end font-medium">{t("list.colOrders")}</th>
                  {money ? <th scope="col" className="px-4 py-3 text-end font-medium">{t("list.colSpent")}</th> : null}
                  {money ? <th scope="col" className="px-4 py-3 text-end font-medium">{t("list.colOutstanding")}</th> : null}
                  <th scope="col" className="px-4 py-3 text-start font-medium">{t("list.colLastOrder")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {result.rows.map((r) => (
                  <tr key={r.id} className="hover:bg-surface-2/60">
                    <td className="px-4 py-3">
                      <Link href={`/app/customers/${r.id}`} className="font-semibold text-primary hover:underline">
                        {r.name}
                      </Link>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1">
                        {r.instagram ? (
                          <span className="text-xs text-muted" dir="ltr">
                            @{r.instagram.replace(/^@+/, "")}
                          </span>
                        ) : null}
                        {r.tags.map((tag) => (
                          <Badge key={tag.id} tone="neutral">
                            {tag.name}
                          </Badge>
                        ))}
                      </div>
                    </td>
                    <td className="num px-4 py-3 whitespace-nowrap" dir="ltr">
                      {r.phone ? formatPhone(r.phone) : "—"}
                    </td>
                    <td className="num px-4 py-3 text-end">{r.orderCount}</td>
                    {money ? (
                      <td className="px-4 py-3 text-end">
                        <Money minor={r.totalSpentMinor} currency={currency} locale={locale} />
                      </td>
                    ) : null}
                    {money ? (
                      <td className="px-4 py-3 text-end">
                        <Money
                          minor={r.outstandingMinor}
                          currency={currency}
                          locale={locale}
                          className={r.outstandingMinor && r.outstandingMinor > 0 ? "font-medium text-danger-text" : "text-muted"}
                        />
                      </td>
                    ) : null}
                    <td className="px-4 py-3 whitespace-nowrap text-muted">{r.lastOrderDate ? formatDate(r.lastOrderDate, locale) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <Pagination page={result.page} pages={result.pages} basePath="/app/customers" params={sp} />
        </>
      )}
    </div>
  );
}

async function CustomerCard({ row: r, currency, locale, money }: { row: CustomerListRow; currency: string; locale: string; money: boolean }) {
  const t = await getTranslations("customers.list");
  return (
    <Link
      href={`/app/customers/${r.id}`}
      className="block rounded-lg border border-border bg-surface p-3 shadow-[var(--shadow-card)] transition-colors hover:border-primary/40"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-semibold">{r.name}</p>
          {r.phone ? (
            <p className="num text-sm text-muted" dir="ltr">
              {formatPhone(r.phone)}
            </p>
          ) : null}
        </div>
        {money ? <Money minor={r.totalSpentMinor} currency={currency} locale={locale} className="font-semibold" /> : null}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-muted">
        <span>{t("orders", { count: r.orderCount })}</span>
        {r.lastOrderDate ? <span>· {t("lastOrder", { date: formatDate(r.lastOrderDate, locale, { style: "short" }) })}</span> : null}
        {money && r.outstandingMinor && r.outstandingMinor > 0 ? (
          <span className="num font-medium text-danger-text">· {t("outstanding", { amount: formatMoney(r.outstandingMinor, currency, locale) })}</span>
        ) : null}
        {r.tags.map((tag) => (
          <Badge key={tag.id} tone="neutral">
            {tag.name}
          </Badge>
        ))}
      </div>
    </Link>
  );
}
