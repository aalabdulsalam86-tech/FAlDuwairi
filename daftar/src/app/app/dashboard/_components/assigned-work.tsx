import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ChevronLeft, Clock, MapPin, PackageCheck, Truck } from "lucide-react";
import type { AssignedOrder, AssignedWork } from "@/server/services/metrics";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { OrderStatusBadge } from "@/components/app/status-badge";
import { formatDate, money } from "@/lib/format";

/** Task-focused dashboard for preparation staff and drivers: their own orders, late first, then today, tomorrow. */
export async function AssignedWorkView({ work, currency, locale }: { work: AssignedWork; currency: string; locale: string }) {
  const t = await getTranslations("dashboard.assigned");
  const total = work.overdue.length + work.dueToday.length + work.dueTomorrow.length;
  if (total === 0) {
    return (
      <Card>
        <EmptyState icon={<PackageCheck />} title={t("allClear")} />
      </Card>
    );
  }
  const groups: { key: string; title: string; date: string | null; items: AssignedOrder[]; tone?: "danger" }[] = [
    ...(work.overdue.length > 0 ? [{ key: "overdue", title: t("overdue"), date: null, items: work.overdue, tone: "danger" as const }] : []),
    { key: "today", title: t("today"), date: work.today, items: work.dueToday },
    { key: "tomorrow", title: t("tomorrow"), date: work.tomorrow, items: work.dueTomorrow },
  ];
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {groups.map((g) => (
        <Card key={g.key} className={g.key === "overdue" ? "lg:col-span-2" : undefined}>
          <CardHeader>
            <div className="min-w-0">
              <CardTitle className="flex items-center gap-2">
                {g.title}
                <Badge tone={g.tone ?? "neutral"} className="num">
                  {t("count", { count: g.items.length })}
                </Badge>
              </CardTitle>
              {g.date ? <p className="num mt-0.5 text-xs text-muted">{formatDate(g.date, locale, { style: "long" })}</p> : null}
            </div>
          </CardHeader>
          <CardContent>
            {g.items.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted">{t("none")}</p>
            ) : (
              <ul className="divide-y divide-border">
                {g.items.map((o) => (
                  <li key={o.id}>
                    <Link
                      href={`/app/orders/${o.id}`}
                      aria-label={t("open", { number: o.orderNumber })}
                      className="flex min-h-11 items-start gap-3 rounded-md py-3 hover:bg-surface-2/60 focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary" aria-hidden>
                        {o.isDriver ? <Truck className="size-4" /> : <PackageCheck className="size-4" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="num font-semibold">{o.orderNumber}</span>
                          <OrderStatusBadge status={o.status} />
                          <Badge tone="info">{o.isDriver ? t("deliver") : o.fulfillment === "pickup" ? t("pickup") : t("prepare")}</Badge>
                        </span>
                        {o.customerName ? <span className="mt-0.5 block truncate text-sm">{o.customerName}</span> : null}
                        {o.itemsSummary ? <span className="mt-0.5 block truncate text-xs text-muted">{o.itemsSummary}</span> : null}
                        <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                          {g.key === "overdue" ? <span className="num">{formatDate(o.workDate, locale, { style: "weekday" })}</span> : null}
                          {o.deliverySlot ? (
                            <span className="flex items-center gap-1">
                              <Clock className="size-3.5" aria-hidden />
                              {t("slot", { slot: o.deliverySlot })}
                            </span>
                          ) : null}
                          {o.area ? (
                            <span className="flex items-center gap-1">
                              <MapPin className="size-3.5" aria-hidden />
                              {o.area}
                            </span>
                          ) : null}
                          {o.collectMinor !== null ? (
                            <span className="num font-medium text-foreground">{t("collect", { amount: money(o.collectMinor, currency, locale) })}</span>
                          ) : null}
                        </span>
                      </span>
                      <ChevronLeft className="mt-2 size-4 shrink-0 text-muted ltr:rotate-180" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
