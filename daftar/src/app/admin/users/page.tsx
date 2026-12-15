import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { listUsers, requireAdmin } from "@/server/services/admin";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/app/pagination";
import { SearchBox } from "@/components/app/search-box";
import { formatDate, formatDateTime } from "@/lib/format";
import { AdminTable, Td } from "../_components/admin-table";
import { ReasonAction } from "../_components/reason-action";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.nav");
  return { title: t("users") };
}

type SP = Record<string, string | string[] | undefined>;
const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

export default async function AdminUsersPage({ searchParams }: { searchParams: Promise<SP> }) {
  const admin = await requireAdmin();
  const sp = await searchParams;
  const t = await getTranslations("admin.users");
  const ta = await getTranslations("admin");
  const locale = await getLocale();
  const result = await listUsers({ q: str(sp.q), page: str(sp.page) });
  const now = new Date().getTime();

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={t("title")} description={t("description", { count: result.total })} />
      <SearchBox placeholder={t("search")} className="w-full sm:w-80" />
      {result.rows.length === 0 ? (
        <Card>
          <EmptyState title={ta("common.noResults")} />
        </Card>
      ) : (
        <AdminTable head={[t("email"), t("businesses"), t("lastSignIn"), ta("common.status"), ta("common.created"), ta("common.actions")]}>
          {result.rows.map((u) => {
            const banned = u.bannedUntil !== null && u.bannedUntil.getTime() > now;
            return (
              <tr key={u.id}>
                <Td>
                  <p className="ltr num">{u.email}</p>
                  {u.fullName ? <p className="text-xs text-muted" dir="auto">{u.fullName}</p> : null}
                  {u.isPlatformAdmin ? <Badge tone="gold" className="mt-1">{t("platformAdmin")}</Badge> : null}
                </Td>
                <Td className="num">{u.businessesOwned}</Td>
                <Td className="whitespace-nowrap">{u.lastSignInAt ? formatDateTime(u.lastSignInAt, locale) : "—"}</Td>
                <Td>
                  <Badge tone={banned ? "danger" : "success"}>{banned ? t("disabled") : t("enabled")}</Badge>
                </Td>
                <Td className="whitespace-nowrap">{formatDate(u.createdAt, locale)}</Td>
                <Td>
                  {u.isPlatformAdmin || u.id === admin.userId ? (
                    <span className="text-xs text-muted">{t("protected")}</span>
                  ) : banned ? (
                    <ReasonAction kind="enableUser" targetId={u.id} label={t("enable")} title={t("enableTitle", { email: u.email })} />
                  ) : (
                    <ReasonAction kind="disableUser" targetId={u.id} label={t("disable")} title={t("disableTitle", { email: u.email })} description={t("disableBody")} variant="destructive-outline" />
                  )}
                </Td>
              </tr>
            );
          })}
        </AdminTable>
      )}
      <Pagination page={result.page} pages={result.pages} basePath="/admin/users" params={sp} />
    </div>
  );
}
