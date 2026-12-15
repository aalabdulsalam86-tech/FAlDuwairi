import type { Metadata } from "next";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { FileSignature, Plus } from "lucide-react";
import { can, requireBusiness } from "@/server/context";
import { listQuotations } from "@/server/services/quotations";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Money } from "@/components/app/money";
import { Pagination } from "@/components/app/pagination";
import { SearchBox } from "@/components/app/search-box";
import { FilterSelect } from "@/components/app/filter-select";
import { formatDate } from "@/lib/format";
import { QUOTATION_STATUSES } from "@/lib/validation/quotation";
import { QuotationStatusBadge } from "./_components/quotation-status-badge";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("quotations");
  return { title: t("title") };
}

type SP = Record<string, string | string[] | undefined>;
const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

export default async function QuotationsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const ctx = await requireBusiness("invoices.read");
  const t = await getTranslations("quotations");
  const tc = await getTranslations("common");
  const locale = await getLocale();
  const q = str(sp.q);
  const status = str(sp.status);
  const result = await listQuotations(ctx, { q, status, page: str(sp.page) });
  const currency = ctx.business.currency;
  const filtered = Boolean(q || status);
  const canWrite = can(ctx, "invoices.write");
  const newButton = canWrite ? (
    <Button asChild>
      <Link href="/app/quotations/new">
        <Plus />
        {t("new")}
      </Link>
    </Button>
  ) : null;

  return (
    <div>
      <PageHeader title={t("title")} description={t("description")} actions={newButton} />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SearchBox placeholder={t("list.searchPlaceholder")} className="w-full sm:w-72" />
        <FilterSelect
          param="status"
          label={tc("status")}
          options={[{ value: "", label: t("list.allStatuses") }, ...QUOTATION_STATUSES.map((s) => ({ value: s, label: t(`status.${s}`) }))]}
        />
        {filtered ? (
          <Link href="/app/quotations" className="inline-flex min-h-10 items-center px-2 text-sm text-primary hover:underline">
            {tc("clearFilters")}
          </Link>
        ) : null}
      </div>

      {result.rows.length === 0 ? (
        <Card>
          <EmptyState
            icon={<FileSignature />}
            title={filtered ? t("list.noResults") : t("list.emptyTitle")}
            description={filtered ? t("list.noResultsHint") : t("list.emptyDescription")}
            action={!filtered ? newButton : null}
          />
        </Card>
      ) : (
        <>
          <ul className="flex flex-col gap-2 md:hidden">
            {result.rows.map((r) => (
              <li key={r.id}>
                <Link href={`/app/quotations/${r.id}`} className="block rounded-lg border border-border bg-surface p-3 hover:bg-surface-2/60">
                  <div className="flex items-center justify-between gap-2">
                    <span className="num font-semibold text-primary">{r.quotationNumber}</span>
                    <QuotationStatusBadge status={r.status} />
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2 text-sm">
                    <span className="min-w-0 truncate text-muted">{r.customerName ?? "—"}</span>
                    <Money minor={r.totalMinor} currency={currency} locale={locale} className="font-medium" />
                  </div>
                  {r.validUntil ? (
                    <div className="mt-0.5 text-xs text-muted">
                      {t("list.colValidUntil")}: <span className="num">{formatDate(r.validUntil, locale)}</span>
                    </div>
                  ) : null}
                </Link>
              </li>
            ))}
          </ul>
          <Card className="hidden overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead className="border-b border-border text-xs text-muted">
                <tr>
                  <th scope="col" className="px-4 py-3 text-start font-medium">{t("list.colNumber")}</th>
                  <th scope="col" className="px-4 py-3 text-start font-medium">{t("list.colCustomer")}</th>
                  <th scope="col" className="px-4 py-3 text-start font-medium">{t("list.colValidUntil")}</th>
                  <th scope="col" className="px-4 py-3 text-start font-medium">{tc("status")}</th>
                  <th scope="col" className="px-4 py-3 text-end font-medium">{t("list.colTotal")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {result.rows.map((r) => (
                  <tr key={r.id} className="hover:bg-surface-2/60">
                    <td className="px-4 py-3">
                      <Link href={`/app/quotations/${r.id}`} className="num inline-flex min-h-11 items-center font-semibold text-primary hover:underline">
                        {r.quotationNumber}
                      </Link>
                      <div className="num text-xs text-muted">{formatDate(r.createdAt, locale, { timeZone: ctx.business.timezone })}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="max-w-52 truncate">{r.customerName ?? "—"}</div>
                    </td>
                    <td className="num px-4 py-3 whitespace-nowrap">{r.validUntil ? formatDate(r.validUntil, locale) : "—"}</td>
                    <td className="px-4 py-3">
                      <QuotationStatusBadge status={r.status} />
                    </td>
                    <td className="px-4 py-3 text-end">
                      <Money minor={r.totalMinor} currency={currency} locale={locale} className="font-medium" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <div className="mt-4">
            <Pagination page={result.page} pages={result.pages} basePath="/app/quotations" params={sp} />
          </div>
        </>
      )}
    </div>
  );
}
