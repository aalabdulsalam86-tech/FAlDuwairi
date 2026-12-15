import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { listSubscriptions, requireAdmin } from "@/server/services/admin";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { FilterSelect } from "@/components/app/filter-select";
import { Pagination } from "@/components/app/pagination";
import { SearchBox } from "@/components/app/search-box";
import { formatDate } from "@/lib/format";
import { AdminTable, Td } from "../_components/admin-table";
import { ReasonAction } from "../_components/reason-action";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.nav");
  return { title: t("subscriptions") };
}

type SP = Record<string, string | string[] | undefined>;
const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
const STATUSES = ["trialing", "active", "past_due", "canceled", "expired"] as const;

export default async function AdminSubscriptionsPage({ searchParams }: { searchParams: Promise<SP> }) {
  await requireAdmin();
  const sp = await searchParams;
  const t = await getTranslations("admin.subscriptions");
  const ta = await getTranslations("admin");
  const ts = await getTranslations("statuses");
  const locale = await getLocale();
  const result = await listSubscriptions({ q: str(sp.q), status: str(sp.status), plan: str(sp.plan), page: str(sp.page) });
  const plans = ["starter", "business", "pro"].map((id) => ({ id, name: ts(`plan.${id}` as never) }));
  const d = (v: Date | null) => (v ? formatDate(v, locale) : "—");

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={t("title")} description={t("description")} />
      <div className="flex flex-wrap items-center gap-2">
        <SearchBox placeholder={t("search")} className="w-full sm:w-72" />
        <FilterSelect
          param="status"
          label={ta("common.status")}
          options={[{ value: "", label: ta("common.allStatuses") }, ...STATUSES.map((s) => ({ value: s, label: ts(`subscription.${s}`) }))]}
        />
        <FilterSelect param="plan" label={ta("common.plan")} options={[{ value: "", label: ta("common.allPlans") }, ...plans.map((p) => ({ value: p.id, label: p.name }))]} />
      </div>
      {result.rows.length === 0 ? (
        <Card>
          <EmptyState title={ta("common.noResults")} />
        </Card>
      ) : (
        <AdminTable head={[t("owner"), ta("common.plan"), ta("common.status"), t("periodEnd"), t("trialEnd"), t("provider"), ta("common.actions")]}>
          {result.rows.map((s) => (
            <tr key={s.id}>
              <Td className="ltr num text-xs">{s.ownerEmail}</Td>
              <Td className="whitespace-nowrap">
                {ts(`plan.${s.planId}` as never)}
                <p className="text-xs text-muted">{t(`interval.${s.billingInterval}`)}</p>
                {s.scheduledPlanId ? <p className="text-xs text-muted">{t("scheduled", { plan: ts(`plan.${s.scheduledPlanId}` as never) })}</p> : null}
              </Td>
              <Td>
                <Badge tone={s.status === "active" ? "success" : s.status === "trialing" ? "info" : s.status === "past_due" ? "warning" : "neutral"}>
                  {ts(`subscription.${s.status}` as never)}
                </Badge>
                {s.cancelAtPeriodEnd && s.status === "active" ? <p className="mt-1 text-xs text-muted">{t("endsAtPeriodEnd")}</p> : null}
                {s.status === "past_due" ? <p className="mt-1 text-xs text-muted">{t("graceUntil", { date: d(s.graceUntil) })}</p> : null}
              </Td>
              <Td className="whitespace-nowrap">{d(s.currentPeriodEnd)}</Td>
              <Td className="whitespace-nowrap">{d(s.trialEndsAt)}</Td>
              <Td className="text-xs">{s.provider ? t(`providers.${s.provider}` as never) : "—"}</Td>
              <Td>
                <div className="flex flex-wrap gap-1.5">
                  {s.trialEndsAt && (s.status === "trialing" || s.status === "expired") ? (
                    <ReasonAction kind="extendTrial" targetId={s.id} label={t("extendTrial")} title={t("extendTitle", { email: s.ownerEmail })} />
                  ) : null}
                  {["trialing", "active", "past_due"].includes(s.status) || !result.rows.some((o) => o.ownerId === s.ownerId && ["trialing", "active", "past_due"].includes(o.status)) ? (
                    <ReasonAction kind="comp" targetId={s.ownerId} label={t("comp")} title={t("compTitle", { email: s.ownerEmail })} description={t("compBody")} plans={plans} />
                  ) : null}
                </div>
              </Td>
            </tr>
          ))}
        </AdminTable>
      )}
      <Pagination page={result.page} pages={result.pages} basePath="/admin/subscriptions" params={sp} />
    </div>
  );
}
