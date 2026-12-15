import type { Metadata } from "next";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { AlertTriangle, Check, FlaskConical, Info, Receipt } from "lucide-react";
import { requireBusiness } from "@/server/context";
import { canRenew, getSubscriptionOverview } from "@/server/services/billing";
import { lostFeatures, overLimits, priceFor, type PlanRow } from "@/server/billing/logic";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Money } from "@/components/app/money";
import { FEATURE_MIN_PLAN, FEATURES, type Feature } from "@/lib/entitlements";
import { formatDate, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CheckoutButton, ScheduleButton, SubscriptionActionButton } from "./_components/billing-buttons";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("subscription");
  return { title: t("title") };
}

type SP = Record<string, string | string[] | undefined>;
const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
const DAY = 86_400_000;
const LIMIT_PARAMS = ["orders", "products", "users", "businesses"] as const;

const STATUS_TONE: Record<string, BadgeProps["tone"]> = {
  trialing: "info",
  active: "success",
  past_due: "warning",
  canceled: "neutral",
  expired: "neutral",
  none: "neutral",
};

export default async function SubscriptionPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const ctx = await requireBusiness("billing.manage");
  const t = await getTranslations("subscription");
  const ts = await getTranslations("statuses");
  const locale = await getLocale();
  const ov = await getSubscriptionOverview(ctx);
  const now = new Date();
  const sub = ov.subscription;
  const current = sub && ["trialing", "active", "past_due"].includes(sub.status) ? sub : null;
  const interval: "month" | "year" =
    str(sp.interval) === "year" || (!str(sp.interval) && current?.billingInterval === "year") ? "year" : "month";
  const planById = new Map(ov.plans.map((p) => [p.id, p]));
  const planName = (id: string) => {
    const p = planById.get(id);
    return p ? (locale === "ar" ? p.nameAr : p.nameEn) : ts(`plan.${id}` as never);
  };
  const date = (d: Date | null | undefined) => formatDate(d ?? null, locale, { style: "long" });
  const currentPlanId = current?.planId ?? "free";
  const currentPlan = planById.get(currentPlanId);
  const ent = ctx.entitlements;
  const manage = ov.isOwner && !ctx.business.isDemo;

  // ---- Current status line ----
  let statusKey: string = sub && !current ? sub.status : (current?.status ?? "none");
  let statusText: string;
  if (!sub) statusText = t("current.none");
  else if (!current) statusText = t("current.ended");
  else if (current.status === "trialing") {
    const end = current.trialEndsAt;
    statusText =
      end && end > now
        ? t("current.trialing", { days: Math.max(0, Math.ceil((end.getTime() - now.getTime()) / DAY)), date: date(end) })
        : t("current.trialEnded");
    if (!end || end <= now) statusKey = "expired";
  } else if (current.status === "past_due") {
    statusText = t("current.pastDue", { date: date(current.graceUntil) });
  } else if (current.provider === "comp") {
    statusText = t("current.comp", { date: date(current.currentPeriodEnd) });
  } else if (current.cancelAtPeriodEnd) {
    statusText = t("current.canceling", { plan: planName(current.planId), date: date(current.currentPeriodEnd) });
  } else if (current.scheduledPlanId) {
    statusText = t("current.scheduled", {
      plan: planName(current.scheduledPlanId),
      interval: t(`interval.${current.scheduledInterval ?? current.billingInterval}`),
      date: date(current.currentPeriodEnd),
    });
  } else if (current.currentPeriodEnd && current.currentPeriodEnd <= now) {
    statusText = t("current.endedGrace", { date: date(current.graceUntil) });
    statusKey = "past_due";
  } else {
    statusText = t("current.active", { date: date(current.currentPeriodEnd) });
  }

  // ---- Notices from links (UpgradePrompt, plan_limit errors, provider cancel URL) ----
  const notices: { tone: "info" | "warning"; text: string }[] = [];
  const feature = str(sp.feature);
  if (feature && (FEATURES as readonly string[]).includes(feature)) {
    notices.push({
      tone: "info",
      text: t("notices.feature", { feature: t(`features.${feature as Feature}`), plan: planName(FEATURE_MIN_PLAN[feature as Feature]) }),
    });
  }
  const limit = str(sp.limit);
  if (limit && (LIMIT_PARAMS as readonly string[]).includes(limit)) notices.push({ tone: "warning", text: t(`notices.limit.${limit as (typeof LIMIT_PARAMS)[number]}`) });
  if (str(sp.checkout) === "canceled") notices.push({ tone: "info", text: t("notices.checkoutCanceled") });
  if (ov.lastCheckout?.status === "failed" && now.getTime() - ov.lastCheckout.createdAt.getTime() < 3 * DAY) {
    notices.push({ tone: "warning", text: t("notices.lastFailed") });
  }

  // ---- Usage vs limits (what is enforced for this business right now) ----
  const usageRows = [
    { key: "ordersPerMonth", label: t("usage.orders"), used: ov.usage.ordersPerMonth, limit: ent.limits.ordersPerMonth },
    { key: "products", label: t("usage.products"), used: ov.usage.products, limit: ent.limits.products },
    { key: "users", label: t("usage.users"), used: ov.usage.users, limit: ent.limits.users },
    { key: "businesses", label: t("usage.businesses"), used: ov.usage.businesses, limit: ent.limits.businesses },
  ] as const;

  const changeDetails = (target: PlanRow) => {
    const over = overLimits(ov.usage, target.limits);
    const lost = currentPlan ? lostFeatures(currentPlan.features, target.features).filter((f) => (FEATURES as readonly string[]).includes(f)) : [];
    if (over.length === 0 && lost.length === 0) return <p className="mt-3 text-sm text-muted">{t("downgrade.nothingLost")}</p>;
    return (
      <div className="mt-3 flex flex-col gap-3 text-sm">
        {over.length > 0 ? (
          <div className="rounded-md bg-warning-soft p-3 text-warning-text">
            <p className="font-medium">{t("downgrade.overTitle", { plan: planName(target.id) })}</p>
            <ul className="mt-1 list-disc ps-5">
              {over.map((o) => (
                <li key={o.metric}>{t(`downgrade.over.${o.metric}`, { used: o.used, limit: o.limit })}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {lost.length > 0 ? (
          <div>
            <p className="font-medium">{t("downgrade.lostFeatures")}</p>
            <p className="mt-1 text-muted">{lost.map((f) => t(`features.${f as Feature}`)).join(locale === "ar" ? "، " : ", ")}</p>
          </div>
        ) : null}
      </div>
    );
  };

  const intervalHref = (i: "month" | "year") => {
    const next = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) if (typeof v === "string" && k !== "interval") next.set(k, v);
    next.set("interval", i);
    return `/app/subscription?${next.toString()}`;
  };

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title={t("title")} description={t("description")} />

      {ov.availability.testMode && ov.availability.available ? (
        <p className="flex items-start gap-2 rounded-lg border border-secondary/40 bg-secondary-soft px-4 py-3 text-sm text-secondary-foreground">
          <FlaskConical className="mt-0.5 size-4 shrink-0" aria-hidden />
          {t("testMode")}
        </p>
      ) : null}
      {!ov.availability.available ? (
        <p className="flex items-start gap-2 rounded-lg border border-border bg-surface-2 px-4 py-3 text-sm">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
          {t("unavailable")}
        </p>
      ) : null}
      {ctx.business.isDemo ? <p className="rounded-lg bg-surface-2 px-4 py-3 text-sm">{t("demoNote")}</p> : null}
      {!ov.isOwner ? <p className="rounded-lg bg-surface-2 px-4 py-3 text-sm">{t("ownerOnly")}</p> : null}
      {notices.map((n) => (
        <p
          key={n.text}
          role={n.tone === "warning" ? "alert" : "status"}
          className={cn(
            "flex items-start gap-2 rounded-lg px-4 py-3 text-sm",
            n.tone === "warning" ? "bg-warning-soft text-warning-text" : "bg-info-soft text-info",
          )}
        >
          {n.tone === "warning" ? <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> : <Info className="mt-0.5 size-4 shrink-0" aria-hidden />}
          {n.text}
        </p>
      ))}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>{t("current.title")}</CardTitle>
              <p className="mt-2 text-2xl font-bold">{planName(currentPlanId)}</p>
            </div>
            <Badge tone={STATUS_TONE[statusKey] ?? "neutral"}>{ts(`subscription.${statusKey}` as never)}</Badge>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <p className="text-sm">{statusText}</p>
            {current && current.status !== "trialing" ? (
              <p className="text-xs text-muted">{t(`interval.${current.billingInterval}`)}</p>
            ) : null}
            <p className="text-xs text-muted">{t("dataSafe")}</p>
            {ov.isOwner && current ? (
              <div className="flex flex-wrap gap-2">
                {current.status === "active" && !current.cancelAtPeriodEnd && current.provider !== "comp" ? (
                  <SubscriptionActionButton
                    action="cancel"
                    label={t("actions.cancel")}
                    confirmTitle={t("actions.cancelTitle")}
                    confirmBody={t("actions.cancelBody", { plan: planName(current.planId), date: date(current.currentPeriodEnd) })}
                    doneMessage={t("actions.canceled")}
                    destructive
                  />
                ) : null}
                {current.status === "active" && current.cancelAtPeriodEnd && current.provider !== "comp" && current.currentPeriodEnd && current.currentPeriodEnd > now ? (
                  <SubscriptionActionButton action="resume" label={t("actions.resume")} doneMessage={t("actions.resumed")} variant="primary" />
                ) : null}
                {current.status === "active" && current.scheduledPlanId ? (
                  <SubscriptionActionButton action="unschedule" label={t("actions.unschedule")} doneMessage={t("actions.unscheduled")} />
                ) : null}
                {manage && ov.availability.available && (canRenew(current, now) || current.status === "past_due") && planById.has(current.planId) && current.planId !== "free" ? (
                  <CheckoutButton
                    planId={current.planId}
                    planName={planName(current.planId)}
                    interval={current.billingInterval}
                    label={t("actions.renew")}
                    notes={[t("checkout.renewNote")]}
                  />
                ) : null}
              </div>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>{t("usage.title")}</CardTitle>
              <CardDescription>{t("usage.description")}</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col gap-4">
              {usageRows.map((u) => {
                const over = u.limit !== null && u.used > u.limit;
                const pct = u.limit === null || u.limit === 0 ? 0 : Math.min(100, Math.round((u.used / u.limit) * 100));
                return (
                  <li key={u.key}>
                    <div className="flex items-baseline justify-between gap-2 text-sm">
                      <span>{u.label}</span>
                      <span className={cn("num", over && "font-semibold text-danger-text")}>
                        {u.limit === null
                          ? t("usage.unlimitedOf", { used: formatNumber(u.used, locale) })
                          : t("usage.of", { used: formatNumber(u.used, locale), limit: formatNumber(u.limit, locale) })}
                      </span>
                    </div>
                    {u.limit !== null ? (
                      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                        <div className={cn("h-full rounded-full", over || pct >= 100 ? "bg-danger" : pct >= 80 ? "bg-warning" : "bg-primary")} style={{ width: `${pct}%` }} />
                      </div>
                    ) : null}
                    {over ? <p className="mt-1 text-xs text-danger-text">{t("usage.over")}</p> : null}
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      </div>

      <section aria-labelledby="plans-title" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="plans-title" className="text-lg font-semibold">
            {t("plans.title")}
          </h2>
          <div className="flex rounded-md border border-border-strong p-0.5" role="group" aria-label={t("plans.interval")}>
            {(["month", "year"] as const).map((i) => (
              <Link
                key={i}
                href={intervalHref(i)}
                aria-current={interval === i ? "true" : undefined}
                scroll={false}
                className={cn(
                  "flex min-h-10 items-center gap-1.5 rounded px-3 text-sm",
                  interval === i ? "bg-primary-soft font-medium text-primary-soft-foreground" : "text-muted",
                )}
              >
                {t(`interval.${i}`)}
                {i === "year" ? <span className="text-xs text-success">{t("plans.yearlySave")}</span> : null}
              </Link>
            ))}
          </div>
        </div>

        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {ov.plans.map((p, idx) => {
            const action = ov.actions[p.id]?.[interval] ?? "none";
            const prev = idx > 0 ? ov.plans[idx - 1] : undefined;
            const newFeatures = (prev ? p.features.filter((f) => !prev.features.includes(f)) : p.features).filter((f) =>
              (FEATURES as readonly string[]).includes(f),
            );
            const samePlan = current?.planId === p.id;
            const isCurrent = p.id === currentPlanId && (!current || current.status !== "active" || current.billingInterval === interval);
            const lim = p.limits;
            return (
              <li key={p.id}>
                <Card className={cn("flex h-full flex-col", isCurrent && "border-primary ring-1 ring-primary")}>
                  <CardHeader>
                    <CardTitle className="text-lg">{planName(p.id)}</CardTitle>
                    {isCurrent ? <Badge tone="primary">{t("plans.current")}</Badge> : null}
                  </CardHeader>
                  <CardContent className="flex flex-1 flex-col gap-4">
                    <p className="flex items-baseline gap-1">
                      <Money minor={priceFor(p, interval)} currency={p.currency} locale={locale} className="text-2xl font-bold" />
                      <span className="text-sm text-muted">{interval === "year" ? t("plans.perYear") : t("plans.perMonth")}</span>
                    </p>
                    <ul className="flex flex-col gap-1 text-sm">
                      <li>{lim.ordersPerMonth == null ? t("plans.limits.ordersUnlimited") : t("plans.limits.orders", { count: lim.ordersPerMonth })}</li>
                      <li>{lim.products == null ? t("plans.limits.productsUnlimited") : t("plans.limits.products", { count: lim.products })}</li>
                      <li>{t("plans.limits.users", { count: lim.users ?? 1 })}</li>
                      <li>{t("plans.limits.businesses", { count: lim.businesses ?? 1 })}</li>
                    </ul>
                    <div className="text-sm">
                      {prev ? <p className="mb-1 font-medium">{t("plans.everythingIn", { plan: planName(prev.id) })}</p> : null}
                      <ul className="flex flex-col gap-1">
                        {newFeatures.map((f) => (
                          <li key={f} className="flex items-start gap-1.5">
                            <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
                            {t(`features.${f as Feature}`)}
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div className="mt-auto flex flex-col gap-2 pt-2">
                      {!manage ? null : action === "checkout" ? (
                        ov.availability.available ? (
                          <CheckoutButton
                            planId={p.id}
                            planName={planName(p.id)}
                            interval={interval}
                            label={current?.status === "active" ? (samePlan ? t("plans.switchYearly") : t("plans.upgrade")) : t("plans.choose")}
                            notes={[
                              current?.status === "trialing" ? t("checkout.trialNote") : current?.status === "active" ? t("checkout.newPeriodNote") : t("checkout.startsNote"),
                            ]}
                          />
                        ) : (
                          <p className="text-xs text-muted">{t("plans.payUnavailable")}</p>
                        )
                      ) : action === "schedule" || action === "cancel" ? (
                        <ScheduleButton
                          planId={p.id}
                          interval={interval}
                          label={action === "cancel" ? t("plans.downgradeFree") : samePlan ? t("plans.switchMonthly") : t("plans.downgrade")}
                          title={t("downgrade.title", { plan: planName(p.id) })}
                          description={
                            action === "cancel"
                              ? t("downgrade.freeBody", { date: date(current?.currentPeriodEnd) })
                              : t("downgrade.body", { date: date(current?.currentPeriodEnd) })
                          }
                          details={changeDetails(p)}
                        />
                      ) : action === "none" && p.id === "free" && current ? (
                        <p className="text-xs text-muted">{current.status === "trialing" ? t("plans.afterTrial") : t("plans.afterGrace")}</p>
                      ) : null}
                    </div>
                  </CardContent>
                </Card>
              </li>
            );
          })}
        </ul>
        <p className="text-xs text-muted">{t("plans.footnote")}</p>
      </section>

      {ov.isOwner ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("history.title")}</CardTitle>
          </CardHeader>
          {ov.invoices.length === 0 ? (
            <EmptyState icon={<Receipt />} title={t("history.empty")} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-border text-xs text-muted">
                  <tr>
                    <th scope="col" className="px-4 py-3 text-start font-medium">{t("history.number")}</th>
                    <th scope="col" className="px-4 py-3 text-start font-medium">{t("history.date")}</th>
                    <th scope="col" className="px-4 py-3 text-start font-medium">{t("history.plan")}</th>
                    <th scope="col" className="px-4 py-3 text-end font-medium">{t("history.amount")}</th>
                    <th scope="col" className="px-4 py-3 text-start font-medium">{t("history.status")}</th>
                    <th scope="col" className="px-4 py-3"><span className="sr-only">{t("history.view")}</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {ov.invoices.map((i) => (
                    <tr key={i.id}>
                      <td className="num px-4 py-2 whitespace-nowrap">{i.number}</td>
                      <td className="px-4 py-2 whitespace-nowrap">{formatDate(i.paidAt ?? i.createdAt, locale)}</td>
                      <td className="px-4 py-2 whitespace-nowrap">
                        {planName(i.planId)} · {t(`interval.${i.billingInterval}`)}
                      </td>
                      <td className="px-4 py-2 text-end">
                        <Money minor={i.amountMinor - i.discountMinor} currency={i.currency} locale={locale} />
                      </td>
                      <td className="px-4 py-2">
                        <Badge tone={i.status === "paid" ? "success" : i.status === "void" ? "neutral" : "warning"}>{t(`history.statuses.${i.status}`)}</Badge>
                      </td>
                      <td className="px-2 py-1 text-end">
                        <Link
                          href={`/billing/invoices/${i.id}`}
                          className="inline-flex min-h-11 items-center px-3 font-medium text-primary hover:underline"
                          aria-label={t("history.viewInvoice", { number: i.number })}
                        >
                          {t("history.view")}
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : null}
    </div>
  );
}
