import type { Metadata } from "next";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { FileText } from "lucide-react";
import { can, requireBusiness } from "@/server/context";
import { listInvoices } from "@/server/services/invoices";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Money } from "@/components/app/money";
import { Pagination } from "@/components/app/pagination";
import { SearchBox } from "@/components/app/search-box";
import { FilterSelect } from "@/components/app/filter-select";
import { formatDate } from "@/lib/format";
import { INVOICE_FILTER_STATUSES } from "@/lib/validation/invoice";
import { IssueInvoiceDialog } from "./_components/issue-invoice-dialog";
import { InvoiceStatusBadge } from "./_components/invoice-status-badge";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("invoices");
  return { title: t("title") };
}

type SP = Record<string, string | string[] | undefined>;
const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const ctx = await requireBusiness("invoices.read");
  const t = await getTranslations("invoices");
  const tc = await getTranslations("common");
  const locale = await getLocale();
  const status = str(sp.status);
  const q = str(sp.q);
  const result = await listInvoices(ctx, { q, status, page: str(sp.page) });
  const filtered = Boolean(q || status);
  const canIssue = can(ctx, "invoices.write") && can(ctx, "orders.read");
  const issue = canIssue ? <IssueInvoiceDialog currency={ctx.business.currency} initialOpen={str(sp.new) === "1"} /> : null;

  return (
    <div>
      <PageHeader title={t("title")} description={t("description")} actions={issue} />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SearchBox placeholder={t("list.searchPlaceholder")} className="w-full sm:w-72" />
        <FilterSelect
          param="status"
          label={tc("status")}
          options={[{ value: "", label: t("list.allStatuses") }, ...INVOICE_FILTER_STATUSES.map((s) => ({ value: s, label: t(`status.${s}`) }))]}
        />
        {filtered ? (
          <Link href="/app/invoices" className="inline-flex min-h-10 items-center px-2 text-sm text-primary hover:underline">
            {tc("clearFilters")}
          </Link>
        ) : null}
      </div>

      {result.rows.length === 0 ? (
        <Card>
          <EmptyState
            icon={<FileText />}
            title={filtered ? t("list.noResults") : t("list.emptyTitle")}
            description={filtered ? t("list.noResultsHint") : t("list.emptyDescription")}
          />
        </Card>
      ) : (
        <>
          <ul className="flex flex-col gap-2 md:hidden">
            {result.rows.map((r) => (
              <li key={r.id}>
                <Link href={`/app/invoices/${r.id}`} className="block rounded-lg border border-border bg-surface p-3 hover:bg-surface-2/60">
                  <div className="flex items-center justify-between gap-2">
                    <span className="num font-semibold text-primary">{r.invoiceNumber}</span>
                    <InvoiceStatusBadge status={r.displayStatus} />
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2 text-sm">
                    <span className="min-w-0 truncate text-muted">{r.customerName ?? tc("walkIn")}</span>
                    <Money minor={r.totalMinor} currency={r.currency} locale={locale} className="font-medium" />
                  </div>
                  <div className="mt-0.5 text-xs text-muted">
                    <span className="num">{formatDate(r.issueDate, locale)}</span>
                    {r.orderNumber ? <span className="num ms-2">· {r.orderNumber}</span> : null}
                  </div>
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
                  <th scope="col" className="px-4 py-3 text-start font-medium">{t("list.colOrder")}</th>
                  <th scope="col" className="px-4 py-3 text-start font-medium">{t("list.colDate")}</th>
                  <th scope="col" className="px-4 py-3 text-start font-medium">{tc("status")}</th>
                  <th scope="col" className="px-4 py-3 text-end font-medium">{t("list.colTotal")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {result.rows.map((r) => (
                  <tr key={r.id} className="hover:bg-surface-2/60">
                    <td className="px-4 py-3">
                      <Link href={`/app/invoices/${r.id}`} className="num inline-flex min-h-11 items-center font-semibold text-primary hover:underline">
                        {r.invoiceNumber}
                      </Link>
                    </td>
                    <td className="px-4 py-3">
                      <div className="max-w-52 truncate">{r.customerName ?? tc("walkIn")}</div>
                    </td>
                    <td className="px-4 py-3">
                      {r.orderNumber && can(ctx, "orders.read") ? (
                        <Link href={`/app/orders/${r.orderId}`} className="num text-primary hover:underline">
                          {r.orderNumber}
                        </Link>
                      ) : (
                        <span className="num">{r.orderNumber ?? "—"}</span>
                      )}
                    </td>
                    <td className="num px-4 py-3 whitespace-nowrap">{formatDate(r.issueDate, locale)}</td>
                    <td className="px-4 py-3">
                      <InvoiceStatusBadge status={r.displayStatus} />
                    </td>
                    <td className="px-4 py-3 text-end">
                      <Money minor={r.totalMinor} currency={r.currency} locale={locale} className="font-medium" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <div className="mt-4">
            <Pagination page={result.page} pages={result.pages} basePath="/app/invoices" params={sp} />
          </div>
        </>
      )}
    </div>
  );
}
