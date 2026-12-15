import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { CheckCircle2, XCircle } from "lucide-react";
import { requireAdmin, systemHealth } from "@/server/services/admin";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { formatDateTime, formatNumber } from "@/lib/format";
import { Stat } from "../_components/admin-table";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.nav");
  return { title: t("health") };
}

export const dynamic = "force-dynamic";

/** Operational checks. Environment variables are shown by NAME only, never their values. */
export default async function AdminHealthPage() {
  await requireAdmin();
  const t = await getTranslations("admin.health");
  const locale = await getLocale();
  const h = await systemHealth();
  const unknown = t("unknown");

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={t("title")} description={t("description")} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat
          label={t("database")}
          value={h.db.ok ? <span className="text-success">{t("ok")}</span> : <span className="text-danger-text">{t("down")}</span>}
          hint={h.db.latencyMs !== null ? t("latency", { ms: h.db.latencyMs }) : undefined}
        />
        <Stat label={t("migrations")} value={h.migrations ? formatNumber(h.migrations.count, locale) : unknown} hint={h.migrations?.latest ?? undefined} />
        <Stat
          label={t("jobsDue")}
          value={h.jobs ? formatNumber(h.jobs.due, locale) : unknown}
          hint={h.jobs ? t("jobsHint", { queued: h.jobs.queued, running: h.jobs.running, failed: h.jobs.failed }) : undefined}
        />
        <Stat
          label={t("webhooks")}
          value={h.webhooks ? formatNumber(h.webhooks.failed24h, locale) : unknown}
          hint={h.webhooks?.lastReceivedAt ? t("lastWebhook", { date: formatDateTime(h.webhooks.lastReceivedAt, locale) }) : t("noWebhooks")}
        />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t("cron")}</CardTitle>
          </CardHeader>
          <CardContent>
            {h.cronRuns.length === 0 ? (
              <p className="text-sm text-muted">{t("noCron")}</p>
            ) : (
              <ul className="flex flex-col gap-2 text-sm">
                {h.cronRuns.map((c) => (
                  <li key={c.job} className="flex flex-wrap items-center justify-between gap-2">
                    <span className="num ltr font-medium">{c.job}</span>
                    <span className="text-xs text-muted">{formatDateTime(c.startedAt, locale)}</span>
                    <Badge tone={c.status === "ok" ? "success" : c.status === "failed" ? "danger" : "info"}>{t(`cronStatus.${c.status}` as never)}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{t("billing")}</CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            {!h.billing.available ? t("billingUnavailable") : h.billing.testMode ? t("billingTest") : t("billingLive")}
          </CardContent>
        </Card>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>{t("env")}</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="mb-3 text-xs text-muted">{t("envNote")}</p>
          <ul className="grid gap-2 sm:grid-cols-2">
            {h.env.map((e) => (
              <li key={e.name} className="flex items-center gap-2 text-sm">
                {e.present ? <CheckCircle2 className="size-4 text-success" aria-hidden /> : <XCircle className="size-4 text-muted" aria-hidden />}
                <span className="num ltr">{e.name}</span>
                <span className="sr-only">{e.present ? t("present") : t("missing")}</span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
