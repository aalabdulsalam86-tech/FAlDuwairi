import type { Metadata } from "next";
import Link from "next/link";
import { after } from "next/server";
import { getLocale, getTranslations } from "next-intl/server";
import {
  AlertTriangle,
  ChevronLeft,
  CircleDollarSign,
  Lightbulb,
  PackagePlus,
  Plus,
  Receipt,
  ShieldAlert,
  ShoppingBag,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { can, requireBusiness } from "@/server/context";
import { env } from "@/server/env";
import { getAssignedWork, getDashboard, isTaskFocused, type Compare, type DashboardTasks } from "@/server/services/metrics";
import { getInsights } from "@/server/services/insights";
import { refreshBusinessNotifications } from "@/server/services/notifications";
import { openDemoAction } from "@/app/actions/demo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { Money } from "@/components/app/money";
import { DASHBOARD_PERIODS, periodFromParams, type Insight, type InsightValue } from "@/lib/insights";
import { formatDate, formatNumber, formatPercent, money } from "@/lib/format";
import { cn } from "@/lib/utils";
import { AssignedWorkView } from "./_components/assigned-work";
import { DashboardCharts } from "./_components/dashboard-charts";
import { MetricCard } from "./_components/metric-card";
import { PeriodPicker, type PeriodPickerLabels } from "./_components/period-picker";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("dashboard");
  return { title: t("title") };
}

type SP = Record<string, string | string[] | undefined>;

/** Signed percentage, isolated so the sign stays with the number inside Arabic text. */
function signedPercent(value: number, locale: string): string {
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  return `⁦${sign}${formatPercent(Math.abs(value), locale)}⁩`;
}

const TASK_KEYS = ["needs_confirmation", "to_prepare", "due_today", "due_tomorrow", "overdue", "unpaid"] as const;

export default async function DashboardPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const ctx = await requireBusiness();
  const locale = await getLocale();
  const t = await getTranslations("dashboard");
  const tc = await getTranslations("common");
  const currency = ctx.business.currency;
  const businessId = ctx.business.id;

  // In-app notifications for this business, at most once an hour, after the response is sent.
  after(async () => {
    try {
      await refreshBusinessNotifications(businessId);
    } catch (error) {
      console.error("notifications refresh failed", error);
    }
  });

  const denied =
    sp.denied === "1" ? (
      <p role="status" className="mb-4 flex items-center gap-2 rounded-md border border-warning/40 bg-warning-soft px-3 py-2 text-sm text-warning-text">
        <ShieldAlert className="size-4 shrink-0" aria-hidden />
        {tc("denied")}
      </p>
    ) : null;

  // Preparation staff and drivers: their own work, no business figures.
  if (isTaskFocused(ctx)) {
    const work = await getAssignedWork(ctx);
    return (
      <div>
        <PageHeader title={t("assigned.title")} description={t("assigned.description")} />
        {denied}
        <AssignedWorkView work={work} currency={currency} locale={locale} />
      </div>
    );
  }

  const period = periodFromParams(sp, ctx.business.timezone);
  const data = await getDashboard(ctx, period, locale);
  const { access, cards, tasks, charts, lowStock } = data;
  const insights = access.orders && data.hasOrders ? await getInsights(ctx, data) : [];
  const tChannel = await getTranslations("statuses.channel");
  const insightTexts = insights.map((i) =>
    t(`insights.${i.key}`, insightValues(i.values, currency, locale, (c) => tChannel(c as never)) as never),
  );

  const pickerLabels: PeriodPickerLabels = {
    period: t("picker.period"),
    from: t("picker.from"),
    to: t("picker.to"),
    apply: t("picker.apply"),
    presets: Object.fromEntries(DASHBOARD_PERIODS.map((p) => [p, t(`periods.${p}`)])) as PeriodPickerLabels["presets"],
  };
  const range = (r: { from: string; to: string }) =>
    r.from === r.to
      ? formatDate(r.from, locale)
      : t("periodRange", { from: formatDate(r.from, locale), to: formatDate(r.to, locale) });

  const quickActions = [
    can(ctx, "orders.write") ? { href: "/app/orders/new", label: t("quickActions.newOrder"), icon: <Plus aria-hidden /> } : null,
    can(ctx, "payments.write") ? { href: "/app/payments?new=1", label: t("quickActions.recordPayment"), icon: <Wallet aria-hidden /> } : null,
    can(ctx, "expenses.write") ? { href: "/app/expenses?new=1", label: t("quickActions.addExpense"), icon: <Receipt aria-hidden /> } : null,
  ].filter((a) => a !== null);

  const showDemo = env().DEMO_ENABLED && !ctx.business.isDemo;
  const isEmpty = access.orders && !data.hasOrders;

  /** Comparison line under a card. */
  const changeProps = (c: Compare, fmt: (n: number) => string) => ({
    change: c.change,
    changeText:
      c.change === null ? tc("noComparison") : c.change === 0 ? t("cards.noChange") : t("cards.change", { change: signedPercent(c.change, locale) }),
    previousText: c.change === null && c.previous === 0 ? undefined : t("cards.previous", { value: fmt(c.previous) }),
  });
  const fmtMoney = (n: number) => money(n, currency, locale);
  const fmtInt = (n: number) => formatNumber(n, locale);
  const moneyValue = (minor: number) => <Money minor={minor} currency={currency} locale={locale} />;

  return (
    <div className="space-y-6">
      <PageHeader
        className="mb-0"
        title={t("title")}
        description={
          <>
            <span className="num">{range(period)}</span>
            {data.hasOrders ? (
              <span className="num block text-xs">{t("comparedWith", { from: formatDate(period.previous.from, locale), to: formatDate(period.previous.to, locale) })}</span>
            ) : null}
          </>
        }
        actions={<PeriodPicker value={period.preset} from={period.from} to={period.to} labels={pickerLabels} />}
      />
      {denied}

      {quickActions.length > 0 ? (
        <nav aria-label={t("quickActions.title")} className="flex flex-wrap gap-2">
          {quickActions.map((a, i) => (
            <Button key={a.href} asChild variant={i === 0 ? "primary" : "outline"}>
              <Link href={a.href}>
                {a.icon}
                {a.label}
              </Link>
            </Button>
          ))}
        </nav>
      ) : null}

      {isEmpty ? (
        <Card>
          <CardHeader>
            <div>
              <CardTitle className="text-lg">{t("empty.title")}</CardTitle>
              <CardDescription>{t("empty.description")}</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {can(ctx, "products.write") ? (
              <EmptyStep href="/app/products/new" icon={<PackagePlus />} title={t("empty.stepProduct")} hint={t("empty.stepProductHint")} />
            ) : null}
            {can(ctx, "orders.write") ? (
              <EmptyStep href="/app/orders/new" icon={<ShoppingBag />} title={t("empty.stepOrder")} hint={t("empty.stepOrderHint")} />
            ) : null}
            {showDemo ? (
              <form action={openDemoAction} className="flex">
                <button
                  type="submit"
                  className="flex min-h-11 w-full items-start gap-3 rounded-lg border border-dashed border-border-strong p-4 text-start hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-secondary-soft text-secondary-foreground [&_svg]:size-5" aria-hidden>
                    <Sparkles />
                  </span>
                  <span>
                    <span className="block font-semibold">{t("empty.demo")}</span>
                    <span className="mt-0.5 block text-sm text-muted">{t("empty.demoHint")}</span>
                  </span>
                </button>
              </form>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {tasks && !isEmpty ? <TaskTiles tasks={tasks} title={t("tasks.title")} label={(k) => t(`tasks.${k}`)} /> : null}

      {!isEmpty && Object.keys(cards).length > 0 ? (
        <section aria-labelledby="dash-cards">
          <h2 id="dash-cards" className="sr-only">
            {t("cards.title")}
          </h2>
          <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-cols-4">
            {cards.netSales ? <MetricCard label={t("cards.netSales")} value={moneyValue(cards.netSales.current)} {...changeProps(cards.netSales, fmtMoney)} /> : null}
            {cards.completedOrders ? (
              <MetricCard
                label={t("cards.completedOrders")}
                value={<span className="num">{fmtInt(cards.completedOrders.current)}</span>}
                {...changeProps(cards.completedOrders, fmtInt)}
              />
            ) : null}
            {cards.averageOrder ? (
              <MetricCard label={t("cards.averageOrder")} value={moneyValue(cards.averageOrder.current)} {...changeProps(cards.averageOrder, fmtMoney)} />
            ) : null}
            {cards.grossProfit ? (
              <MetricCard
                label={t("cards.grossProfit")}
                value={moneyValue(cards.grossProfit.current)}
                {...changeProps(cards.grossProfit, fmtMoney)}
                estimatedLabel={cards.grossProfit.estimatedOrders > 0 ? tc("estimated") : null}
                note={cards.grossProfit.estimatedOrders > 0 ? t("cards.estimatedNote", { count: cards.grossProfit.estimatedOrders }) : null}
              />
            ) : null}
            {cards.operatingProfit ? (
              <MetricCard
                label={t("cards.operatingProfit")}
                value={moneyValue(cards.operatingProfit.current)}
                {...changeProps(cards.operatingProfit, fmtMoney)}
                estimatedLabel={cards.operatingProfit.estimatedOrders > 0 ? tc("estimated") : null}
                note={<span className="num">{t("cards.afterExpenses", { amount: fmtMoney(cards.operatingProfit.operatingExpensesMinor) })}</span>}
              />
            ) : null}
            {cards.cashCollected ? (
              <MetricCard label={t("cards.cashCollected")} value={moneyValue(cards.cashCollected.current)} {...changeProps(cards.cashCollected, fmtMoney)} />
            ) : null}
            {cards.outstanding ? (
              <MetricCard
                label={t("cards.outstanding")}
                value={moneyValue(cards.outstanding.amountMinor)}
                note={<span className="num">{t("cards.outstandingNote", { count: cards.outstanding.orders })}</span>}
                href={cards.outstanding.orders > 0 ? "/app/orders?attention=unpaid" : undefined}
              />
            ) : null}
            {cards.newCustomers ? (
              <MetricCard
                label={t("cards.newCustomers")}
                value={<span className="num">{fmtInt(cards.newCustomers.current)}</span>}
                {...changeProps(cards.newCustomers, fmtInt)}
              />
            ) : null}
          </div>
          {access.money ? <p className="mt-2 text-xs text-muted">{t("basis")}</p> : null}
        </section>
      ) : null}

      {insights.length > 0 ? (
        <InsightList
          insights={insights}
          texts={insightTexts}
          title={t("insights.title")}
          description={t("insights.description")}
          openLabel={t("insights.open")}
        />
      ) : null}

      {charts && data.hasOrders ? (
        <DashboardCharts charts={charts} money={access.money} costs={access.costs} payments={access.payments} currency={currency} locale={locale} />
      ) : null}

      {lowStock.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <AlertTriangle className="size-4 text-warning-text" aria-hidden />
              {t("lowStock.title")}
            </CardTitle>
            <Button asChild variant="ghost" size="sm" className="min-h-11">
              <Link href="/app/inventory">
                {t("lowStock.viewAll")}
                <ChevronLeft className="ltr:rotate-180" aria-hidden />
              </Link>
            </Button>
          </CardHeader>
          <CardContent>
            <ul className="divide-y divide-border">
              {lowStock.slice(0, 5).map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <span className="min-w-0 truncate">{item.name}</span>
                  <span className="flex shrink-0 items-center gap-2">
                    <Badge tone={item.stock <= 0 ? "danger" : "warning"} className="num">
                      {t("lowStock.left", { stock: formatNumber(item.stock, locale) })}
                    </Badge>
                    <span className="num text-xs text-muted">{t("lowStock.threshold", { threshold: formatNumber(item.threshold, locale) })}</span>
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      {!access.orders && Object.keys(cards).length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center text-sm text-muted">{t("noAccess")}</CardContent>
        </Card>
      ) : null}
    </div>
  );
}

function EmptyStep({ href, icon, title, hint }: { href: string; icon: React.ReactNode; title: string; hint: string }) {
  return (
    <Link
      href={href}
      className="flex min-h-11 items-start gap-3 rounded-lg border border-border p-4 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring"
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary [&_svg]:size-5" aria-hidden>
        {icon}
      </span>
      <span>
        <span className="block font-semibold">{title}</span>
        <span className="mt-0.5 block text-sm text-muted">{hint}</span>
      </span>
    </Link>
  );
}

function TaskTiles({ tasks, title, label }: { tasks: DashboardTasks; title: string; label: (k: (typeof TASK_KEYS)[number] | "lowStock") => string }) {
  const tiles = [
    ...TASK_KEYS.filter((k) => tasks[k] !== null).map((k) => ({
      key: k,
      count: tasks[k] ?? 0,
      href: `/app/orders?attention=${k}`,
      urgent: k === "overdue" || k === "needs_confirmation",
    })),
    ...(tasks.lowStock !== null ? [{ key: "lowStock" as const, count: tasks.lowStock, href: "/app/inventory", urgent: true }] : []),
  ];
  return (
    <section aria-labelledby="dash-tasks">
      <h2 id="dash-tasks" className="mb-2 text-sm font-semibold text-muted">
        {title}
      </h2>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
        {tiles.map((tile) => (
          <li key={tile.key}>
            <Link
              href={tile.href}
              className={cn(
                "flex min-h-16 flex-col justify-between gap-1 rounded-lg border bg-surface p-3 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring",
                tile.urgent && tile.count > 0 ? "border-warning/50" : "border-border",
              )}
            >
              <span className="text-xs text-muted">{label(tile.key)}</span>
              <span className={cn("num text-xl font-bold", tile.count === 0 && "text-muted")}>{tile.count}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

const TONE_ICON = {
  positive: { icon: TrendingUp, className: "bg-success-soft text-success" },
  negative: { icon: TrendingDown, className: "bg-danger-soft text-danger-text" },
  warning: { icon: AlertTriangle, className: "bg-warning-soft text-warning-text" },
  info: { icon: Lightbulb, className: "bg-info-soft text-info" },
} as const;

function InsightList({
  insights,
  texts,
  title,
  description,
  openLabel,
}: {
  insights: Insight[];
  texts: string[];
  title: string;
  description: string;
  openLabel: string;
}) {
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle className="flex items-center gap-2">
            <CircleDollarSign className="size-4 text-muted" aria-hidden />
            {title}
          </CardTitle>
          <CardDescription>{description}</CardDescription>
        </div>
      </CardHeader>
      <CardContent>
        <ul className="divide-y divide-border">
          {insights.map((i, idx) => {
            const tone = TONE_ICON[i.tone];
            const Icon = tone.icon;
            return (
              <li key={i.key} className="flex items-start gap-3 py-3">
                <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-full", tone.className)} aria-hidden>
                  <Icon className="size-4 rtl:-scale-x-100" />
                </span>
                <p className="num flex-1 text-sm leading-6">{texts[idx]}</p>
                {i.href ? (
                  <Button asChild variant="ghost" size="sm" className="min-h-11 shrink-0">
                    <Link href={i.href}>
                      {openLabel}
                      <ChevronLeft className="ltr:rotate-180" aria-hidden />
                    </Link>
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}

/** Formats insight values for the message: money and percentages as text, counts as numbers (for plurals). */
function insightValues(
  values: Record<string, InsightValue>,
  currency: string,
  locale: string,
  channelName: (channel: string) => string,
): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(values)) {
    switch (v.type) {
      case "money":
        out[k] = money(v.minor, currency, locale);
        break;
      case "percent":
        out[k] = formatPercent(v.value, locale);
        break;
      case "count":
        out[k] = v.value;
        break;
      case "text":
        out[k] = v.value;
        break;
      case "channel":
        out[k] = channelName(v.value);
        break;
      case "list":
        out[k] = new Intl.ListFormat(locale === "ar" ? "ar" : "en", { style: "long", type: "conjunction" }).format(v.items);
        break;
    }
  }
  return out;
}
