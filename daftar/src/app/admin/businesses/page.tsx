import type { Metadata } from "next";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { listBusinesses, requireAdmin } from "@/server/services/admin";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { FilterSelect } from "@/components/app/filter-select";
import { Pagination } from "@/components/app/pagination";
import { SearchBox } from "@/components/app/search-box";
import { formatDate } from "@/lib/format";
import { AdminTable, Td } from "../_components/admin-table";
import { ReasonAction } from "../_components/reason-action";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.nav");
  return { title: t("businesses") };
}

type SP = Record<string, string | string[] | undefined>;
const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

export default async function AdminBusinessesPage({ searchParams }: { searchParams: Promise<SP> }) {
  await requireAdmin();
  const sp = await searchParams;
  const t = await getTranslations("admin.businesses");
  const ta = await getTranslations("admin");
  const ts = await getTranslations("statuses");
  const locale = await getLocale();
  const result = await listBusinesses({ q: str(sp.q), status: str(sp.status), plan: str(sp.plan), page: str(sp.page) });

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={t("title")} description={t("description", { count: result.total })} />
      <div className="flex flex-wrap items-center gap-2">
        <SearchBox placeholder={t("search")} className="w-full sm:w-72" />
        <FilterSelect
          param="status"
          label={ta("common.status")}
          options={[
            { value: "", label: ta("common.allStatuses") },
            { value: "active", label: t("status.active") },
            { value: "suspended", label: t("status.suspended") },
            { value: "demo", label: t("demo") },
          ]}
        />
        <FilterSelect
          param="plan"
          label={ta("common.plan")}
          options={[{ value: "", label: ta("common.allPlans") }, ...["free", "starter", "business", "pro"].map((p) => ({ value: p, label: ts(`plan.${p}` as never) }))]}
        />
      </div>
      {result.rows.length === 0 ? (
        <Card>
          <EmptyState title={ta("common.noResults")} />
        </Card>
      ) : (
        <AdminTable head={[t("name"), t("owner"), ta("common.plan"), ta("common.status"), t("members"), ta("common.created"), ta("common.actions")]}>
          {result.rows.map((b) => (
            <tr key={b.id}>
              <Td>
                <p className="font-medium" dir="auto">
                  {b.name}
                </p>
                <p className="num ltr text-xs text-muted">{b.slug}</p>
                <Link href={`/admin/audit?business=${b.id}`} className="inline-flex min-h-8 items-center text-xs text-primary hover:underline">
                  {t("auditLink")}
                </Link>
              </Td>
              <Td className="ltr num text-xs">{b.ownerEmail}</Td>
              <Td className="whitespace-nowrap">
                {b.isDemo ? <Badge tone="gold">{t("demo")}</Badge> : ts(`plan.${b.planId ?? "free"}` as never)}
                {b.subscriptionStatus ? <p className="text-xs text-muted">{ts(`subscription.${b.subscriptionStatus}` as never)}</p> : null}
              </Td>
              <Td>
                <Badge tone={b.status === "active" ? "success" : "danger"}>{t(`status.${b.status}`)}</Badge>
                {b.suspendedReason ? <p className="mt-1 max-w-56 text-xs text-muted" dir="auto">{b.suspendedReason}</p> : null}
              </Td>
              <Td className="num">{b.members}</Td>
              <Td className="whitespace-nowrap">{formatDate(b.createdAt, locale)}</Td>
              <Td>
                {b.status === "active" ? (
                  <ReasonAction kind="suspend" targetId={b.id} label={t("suspend")} title={t("suspendTitle", { name: b.name })} description={t("suspendBody")} variant="destructive-outline" />
                ) : (
                  <ReasonAction kind="unsuspend" targetId={b.id} label={t("unsuspend")} title={t("unsuspendTitle", { name: b.name })} />
                )}
              </Td>
            </tr>
          ))}
        </AdminTable>
      )}
      <Pagination page={result.page} pages={result.pages} basePath="/admin/businesses" params={sp} />
    </div>
  );
}
