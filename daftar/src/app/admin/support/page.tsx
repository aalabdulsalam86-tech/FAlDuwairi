import type { Metadata } from "next";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { listTickets, requireAdmin } from "@/server/services/admin";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { FilterSelect } from "@/components/app/filter-select";
import { Pagination } from "@/components/app/pagination";
import { SearchBox } from "@/components/app/search-box";
import { formatDateTime } from "@/lib/format";
import { AdminTable, Td } from "../_components/admin-table";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.nav");
  return { title: t("support") };
}

type SP = Record<string, string | string[] | undefined>;
const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
const TONE = { open: "info", pending: "warning", closed: "neutral" } as const;

export default async function AdminSupportPage({ searchParams }: { searchParams: Promise<SP> }) {
  await requireAdmin();
  const sp = await searchParams;
  const t = await getTranslations("admin.support");
  const ta = await getTranslations("admin");
  const locale = await getLocale();
  const result = await listTickets({ status: str(sp.status), q: str(sp.q), page: str(sp.page) });

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={t("title")} description={t("description", { count: result.total })} />
      <div className="flex flex-wrap items-center gap-2">
        <SearchBox placeholder={t("search")} className="w-full sm:w-72" />
        <FilterSelect
          param="status"
          label={ta("common.status")}
          options={[{ value: "", label: ta("common.allStatuses") }, ...(["open", "pending", "closed"] as const).map((s) => ({ value: s, label: t(`status.${s}`) }))]}
        />
      </div>
      {result.rows.length === 0 ? (
        <Card>
          <EmptyState title={t("empty")} />
        </Card>
      ) : (
        <AdminTable head={[t("subject"), t("from"), ta("common.status"), t("updated")]}>
          {result.rows.map((tk) => (
            <tr key={tk.id}>
              <Td>
                <Link href={`/admin/support/${tk.id}`} className="inline-flex min-h-9 items-center font-medium text-primary hover:underline" dir="auto">
                  {tk.subject}
                </Link>
                <p className="text-xs text-muted">{t("messages", { count: tk.messages })}</p>
              </Td>
              <Td>
                <p className="ltr num text-xs">{tk.userEmail}</p>
                {tk.businessName ? <p className="text-xs text-muted" dir="auto">{tk.businessName}</p> : null}
              </Td>
              <Td>
                <div className="flex flex-wrap gap-1">
                  <Badge tone={TONE[tk.status]}>{t(`status.${tk.status}`)}</Badge>
                  {tk.priority === "high" ? <Badge tone="danger">{t("priority")}</Badge> : null}
                </div>
              </Td>
              <Td className="whitespace-nowrap">{formatDateTime(tk.updatedAt, locale)}</Td>
            </tr>
          ))}
        </AdminTable>
      )}
      <Pagination page={result.page} pages={result.pages} basePath="/admin/support" params={sp} />
    </div>
  );
}
