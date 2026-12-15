import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { getDashboardMetrics, requireAdmin } from "@/server/services/admin";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { Money } from "@/components/app/money";
import { formatNumber, formatPercent } from "@/lib/format";
import { divRound } from "@/lib/money";
import { AdminTable, Stat, Td } from "../_components/admin-table";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.nav");
  return { title: t("dashboard") };
}

/** Aggregates only: no merchant customer, order or payment contents. */
export default async function AdminDashboardPage() {
  await requireAdmin();
  const t = await getTranslations("admin.dashboard");
  const ts = await getTranslations("statuses");
  const locale = await getLocale();
  const m = await getDashboardMetrics();
  const n = (v: number) => formatNumber(v, locale);
  const conversion = m.trials.ended > 0 ? divRound(m.trials.converted * 1000, m.trials.ended) / 10 : null;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title={t("title")} description={t("description")} />
      <section aria-label={t("accounts")} className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label={t("businessesTotal")} value={n(m.businessesTotal)} hint={t("newThisMonth", { count: m.businessesNewThisMonth })} />
        <Stat label={t("businessesActive")} value={n(m.businessesActive)} hint={t("activeHint")} />
        <Stat label={t("users")} value={n(m.users)} hint={t("newThisMonth", { count: m.usersNewThisMonth })} />
        <Stat label={t("suspended")} value={n(m.businessesSuspended)} />
      </section>
      <section aria-label={t("revenue")} className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label={t("mrr")} value={<Money minor={m.mrrMinor} currency="KWD" locale={locale} />} hint={t("mrrHint", { count: m.payingAccounts })} />
        <Stat label={t("revenueMonth")} value={<Money minor={m.revenueThisMonthMinor} currency="KWD" locale={locale} />} />
        <Stat
          label={t("trialConversion")}
          value={formatPercent(conversion, locale)}
          hint={t("trialHint", { converted: m.trials.converted, ended: m.trials.ended, active: m.trials.active })}
        />
        <Stat label={t("comped")} value={n(m.compedAccounts)} />
      </section>
      <section aria-label={t("operations")} className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label={t("webhookFailures")} value={n(m.webhookFailures.last30)} hint={t("totalHint", { count: m.webhookFailures.total })} />
        <Stat label={t("jobErrors")} value={n(m.jobs.failed)} hint={t("queuedHint", { count: m.jobs.queued })} />
        <Stat label={t("openTickets")} value={n(m.openTickets)} />
      </section>
      <Card>
        <CardHeader>
          <CardTitle>{t("subscriptions")}</CardTitle>
        </CardHeader>
        <CardContent className="px-0 pb-0 sm:px-0">
          {m.subscriptions.length === 0 ? (
            <p className="px-4 pb-4 text-sm text-muted sm:px-5">{t("noSubscriptions")}</p>
          ) : (
            <AdminTable head={[t("plan"), t("status"), t("count")]} className="rounded-none border-0 shadow-none">
              {m.subscriptions.map((s) => (
                <tr key={`${s.planId}-${s.status}`}>
                  <Td>{ts(`plan.${s.planId}` as never)}</Td>
                  <Td>{ts(`subscription.${s.status}` as never)}</Td>
                  <Td className="num">{n(s.count)}</Td>
                </tr>
              ))}
            </AdminTable>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
