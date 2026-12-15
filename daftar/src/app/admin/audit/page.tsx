import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { listAuditLogs, requireAdmin } from "@/server/services/admin";
import { isUuid } from "@/server/db";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Label } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/app/pagination";
import { formatDateTime } from "@/lib/format";
import { isIsoDate } from "@/lib/finance/period";
import { AdminTable, Td } from "../_components/admin-table";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.nav");
  return { title: t("audit") };
}

type SP = Record<string, string | string[] | undefined>;
const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

export default async function AdminAuditPage({ searchParams }: { searchParams: Promise<SP> }) {
  await requireAdmin();
  const sp = await searchParams;
  const t = await getTranslations("admin.audit");
  const ta = await getTranslations("admin");
  const locale = await getLocale();
  const business = str(sp.business) && isUuid(str(sp.business)) ? str(sp.business) : undefined;
  const from = str(sp.from) && isIsoDate(str(sp.from)) ? str(sp.from) : undefined;
  const to = str(sp.to) && isIsoDate(str(sp.to)) ? str(sp.to) : undefined;
  const action = str(sp.action)?.slice(0, 60);
  const result = await listAuditLogs({ business, action, from, to, page: str(sp.page) });

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={t("title")} description={t("description")} />
      <Card className="p-4">
        <form method="get" action="/admin/audit" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 lg:items-end">
          <div className="flex flex-col gap-1.5 lg:col-span-2">
            <Label htmlFor="audit-business">{t("business")}</Label>
            <Input id="audit-business" name="business" defaultValue={business ?? ""} dir="ltr" className="num" placeholder={t("businessPlaceholder")} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="audit-action">{t("action")}</Label>
            <Input id="audit-action" name="action" defaultValue={action ?? ""} dir="ltr" placeholder="admin.business" maxLength={60} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="audit-from">{t("from")}</Label>
            <Input id="audit-from" name="from" type="date" dir="ltr" defaultValue={from ?? ""} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="audit-to">{t("to")}</Label>
            <Input id="audit-to" name="to" type="date" dir="ltr" defaultValue={to ?? ""} />
          </div>
          <div className="flex gap-2 lg:col-span-5">
            <Button type="submit">{t("apply")}</Button>
            <Button asChild variant="ghost">
              <a href="/admin/audit">{t("clear")}</a>
            </Button>
          </div>
        </form>
      </Card>
      <p className="text-xs text-muted">{t("privacyNote")}</p>
      {result.rows.length === 0 ? (
        <Card>
          <EmptyState title={ta("common.noResults")} />
        </Card>
      ) : (
        <AdminTable head={[t("when"), t("action"), t("actor"), t("business"), t("entity"), t("data")]}>
          {result.rows.map((r) => (
            <tr key={r.id}>
              <Td className="whitespace-nowrap text-xs">{formatDateTime(r.createdAt, locale)}</Td>
              <Td className="num ltr text-xs font-medium">{r.action}</Td>
              <Td className="ltr num text-xs">{r.actorEmail ?? t("system")}</Td>
              <Td className="text-xs" dir="auto">{r.businessName ?? "—"}</Td>
              <Td className="ltr num text-xs">
                {r.entityType ?? "—"}
                {r.entityId ? <span className="block text-muted">{r.entityId.slice(0, 8)}</span> : null}
              </Td>
              <Td className="max-w-xs text-xs">
                {r.data ? <code className="ltr block break-all whitespace-pre-wrap text-muted">{JSON.stringify(r.data).slice(0, 400)}</code> : <span className="text-muted">{t("hidden")}</span>}
              </Td>
            </tr>
          ))}
        </AdminTable>
      )}
      <Pagination page={result.page} pages={result.pages} basePath="/admin/audit" params={sp} />
    </div>
  );
}
