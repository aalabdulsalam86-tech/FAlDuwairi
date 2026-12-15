import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { CalendarDays, CalendarX, ChevronLeft, ChevronRight, Plus, TriangleAlert } from "lucide-react";
import { can, requireBusiness } from "@/server/context";
import { businessToday } from "@/server/services/common";
import { canSeeCalendar, getCalendar, type CalendarOrder, type ScheduleSettings } from "@/server/services/schedule";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { Money } from "@/components/app/money";
import { OrderStatusBadge, PaymentStatusBadge } from "@/components/app/status-badge";
import { UpgradePrompt } from "@/components/app/upgrade-prompt";
import { hasFeature } from "@/lib/entitlements";
import type { OrderStatus } from "@/lib/finance";
import { formatDate } from "@/lib/format";
import { areaLabel } from "@/lib/kuwait/areas";
import { cn } from "@/lib/utils";
import { anchorDate, isSameMonth, monthGrid, shiftAnchor, weekDays, weekdayOf, type CalendarView } from "./_lib/grid";
import { dayNumber, monthLabel, weekdayLabel } from "./_lib/labels";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("calendar");
  return { title: t("title") };
}

type SP = Record<string, string | string[] | undefined>;
const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

/** Status colours for the month grid dots (same families as the status badges). */
const STATUS_DOT: Record<OrderStatus, string> = {
  draft: "bg-muted",
  pending: "bg-warning",
  confirmed: "bg-info",
  preparing: "bg-secondary",
  ready: "bg-primary",
  out_for_delivery: "bg-primary/45",
  completed: "bg-success",
  cancelled: "bg-muted",
  returned: "bg-danger",
};
const LEGEND: OrderStatus[] = ["pending", "confirmed", "preparing", "ready", "out_for_delivery", "completed"];

export default async function CalendarPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const ctx = await requireBusiness();
  if (!canSeeCalendar(ctx)) redirect("/app/dashboard?denied=1");
  const t = await getTranslations("calendar");
  const ts = await getTranslations("statuses");
  if (!hasFeature(ctx.entitlements, "calendar")) {
    return (
      <div>
        <PageHeader title={t("title")} description={t("description")} />
        <UpgradePrompt feature="calendar" canManageBilling={can(ctx, "billing.manage")} />
      </div>
    );
  }

  const locale = await getLocale();
  const today = businessToday(ctx);
  const view: CalendarView = str(sp.view) === "week" ? "week" : "month";
  const anchor = anchorDate(str(sp.date), today);
  const grid = view === "month" ? monthGrid(anchor) : null;
  const days = grid ? grid.weeks.flat() : weekDays(anchor);
  const data = await getCalendar(ctx, { from: days[0]!, to: days[days.length - 1]! });
  const byDay = new Map<string, CalendarOrder[]>();
  for (const o of data.orders) byDay.set(o.deliveryDate, [...(byDay.get(o.deliveryDate) ?? []), o]);
  const { settings, showCapacity } = data;
  const currency = ctx.business.currency;

  const href = (params: { view?: CalendarView; date?: string }) => {
    const next = new URLSearchParams();
    const v = params.view ?? view;
    if (v !== "month") next.set("view", v);
    const d = params.date ?? anchor;
    if (d !== today) next.set("date", d);
    const qs = next.toString();
    return `/app/calendar${qs ? `?${qs}` : ""}`;
  };
  const prev = shiftAnchor(anchor, view, -1);
  const next = shiftAnchor(anchor, view, 1);
  const title = view === "month" ? monthLabel(anchor, locale) : t("weekOf", { date: formatDate(days[0]!, locale, { style: "short" }) });

  return (
    <div>
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          can(ctx, "orders.write") ? (
            <Button asChild>
              <Link href="/app/orders/new">
                <Plus />
                {t("newOrder")}
              </Link>
            </Button>
          ) : null
        }
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" asChild>
            <Link href={href({ date: prev })} aria-label={view === "month" ? t("previousMonth") : t("previousWeek")}>
              <ChevronRight className="ltr:rotate-180" />
            </Link>
          </Button>
          <Button variant="outline" size="icon" asChild>
            <Link href={href({ date: next })} aria-label={view === "month" ? t("nextMonth") : t("nextWeek")}>
              <ChevronLeft className="ltr:rotate-180" />
            </Link>
          </Button>
          <Button variant="ghost" asChild>
            <Link href={href({ date: today })}>{t("today")}</Link>
          </Button>
          <h2 className="ms-1 text-lg font-semibold" aria-live="polite">
            {title}
          </h2>
        </div>
        <div className="flex rounded-md border border-border-strong p-0.5" role="group" aria-label={t("views.label")}>
          {(["month", "week"] as const).map((v) => (
            <Link
              key={v}
              href={href({ view: v })}
              aria-current={view === v ? "page" : undefined}
              className={cn(
                "flex min-h-11 items-center rounded px-3 text-sm",
                view === v ? "bg-primary-soft font-medium text-primary-soft-foreground" : "text-muted hover:text-foreground",
              )}
            >
              {t(`views.${v}`)}
            </Link>
          ))}
        </div>
      </div>

      {grid ? (
        <>
          <nav className="-mx-4 mb-2 sm:mx-0" aria-label={title}>
            <div className="grid grid-cols-7 gap-px" aria-hidden>
              {grid.weeks[0]!.map((d) => (
                <div
                  key={d}
                  className={cn("py-1 text-center text-xs font-medium text-muted", settings.closedWeekdays.includes(weekdayOf(d)) && "text-muted/60")}
                >
                  <span className="sm:hidden">{weekdayLabel(d, locale, "narrow")}</span>
                  <span className="hidden sm:inline">{weekdayLabel(d, locale)}</span>
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-px overflow-hidden border-y border-border bg-border sm:rounded-lg sm:border">
              {grid.weeks.flat().map((d) => {
                const orders = byDay.get(d) ?? [];
                const closed = settings.closedWeekdays.includes(weekdayOf(d));
                const max = showCapacity ? settings.maxOrdersPerDay : null;
                const full = max !== null && orders.length >= max;
                const near = max !== null && !full && orders.length * 5 >= max * 4;
                const selected = d === anchor;
                return (
                  <Link
                    key={d}
                    href={href({ date: d })}
                    scroll={false}
                    aria-current={selected ? "date" : undefined}
                    aria-label={t("openDay", { date: formatDate(d, locale, { style: "long" }), count: orders.length })}
                    className={cn(
                      "relative flex min-h-14 flex-col gap-0.5 bg-surface p-1 text-start outline-none hover:bg-surface-2 focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-ring sm:min-h-24 sm:p-1.5",
                      !isSameMonth(d, anchor) && "text-muted/70",
                      closed && "bg-surface-2 [background-image:repeating-linear-gradient(135deg,transparent_0_6px,var(--border)_6px_7px)]",
                      selected && "z-[1] outline-2 -outline-offset-2 outline-primary",
                    )}
                  >
                    <span
                      className={cn(
                        "num flex size-6 items-center justify-center rounded-full text-xs font-semibold sm:text-sm",
                        d === today && "bg-primary text-primary-foreground",
                      )}
                    >
                      {dayNumber(d)}
                    </span>
                    {orders.length > 0 ? (
                      <span
                        className={cn(
                          "num w-fit rounded px-1 text-[11px] font-medium leading-4 sm:text-xs",
                          full ? "bg-danger-soft text-danger-text" : near ? "bg-warning-soft text-warning-text" : "bg-primary-soft text-primary-soft-foreground",
                        )}
                      >
                        {max !== null ? t("capacity", { count: orders.length, max }) : orders.length}
                      </span>
                    ) : null}
                    {orders.length > 0 ? (
                      <span className="hidden flex-wrap gap-0.5 sm:flex" aria-hidden>
                        {orders.slice(0, 12).map((o) => (
                          <span key={o.id} className={cn("size-2 rounded-full", STATUS_DOT[o.status])} />
                        ))}
                      </span>
                    ) : null}
                    {closed ? <span className="mt-auto hidden text-[11px] text-muted sm:block">{t("closed")}</span> : null}
                    {full && !closed ? <span className="mt-auto hidden text-[11px] font-medium text-danger-text sm:block">{t("full")}</span> : null}
                  </Link>
                );
              })}
            </div>
          </nav>
          <Legend label={t("legend")} statusLabel={(s) => ts(`order.${s}`)} />
          <section aria-labelledby="day-agenda" className="mt-5">
            <DayAgenda
              id="day-agenda"
              date={anchor}
              orders={byDay.get(anchor) ?? []}
              settings={settings}
              showCapacity={showCapacity}
              currency={currency}
              locale={locale}
              heading
            />
          </section>
        </>
      ) : (
        <div className="flex flex-col gap-4">
          {days.map((d) => (
            <section key={d} aria-labelledby={`day-${d}`}>
              <DayAgenda
                id={`day-${d}`}
                date={d}
                orders={byDay.get(d) ?? []}
                settings={settings}
                showCapacity={showCapacity}
                currency={currency}
                locale={locale}
                isToday={d === today}
              />
            </section>
          ))}
        </div>
      )}

      {data.undated.count > 0 ? (
        <Card className="mt-5 p-4">
          <details>
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 font-medium [&::-webkit-details-marker]:hidden">
              <CalendarX className="size-5 shrink-0 text-warning-text" aria-hidden />
              <span className="flex-1">{t("undated.title", { count: data.undated.count })}</span>
              <span className="text-sm text-primary">{t("undated.show")}</span>
            </summary>
            <p className="mb-2 text-sm text-muted">{t("undated.hint")}</p>
            <ul className="flex flex-col divide-y divide-border">
              {data.undated.rows.map((o) => (
                <li key={o.id}>
                  <Link href={`/app/orders/${o.id}`} className="flex min-h-12 items-center justify-between gap-2 py-1.5 hover:bg-surface-2/60">
                    <span className="min-w-0">
                      <span className="num me-2 font-semibold text-primary">{o.orderNumber}</span>
                      <span className="truncate">{o.customerName ?? ""}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <span className="text-xs text-muted">{formatDate(o.orderDate, locale, { style: "short" })}</span>
                      <OrderStatusBadge status={o.status} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            {data.undated.count > data.undated.rows.length ? <p className="mt-2 text-xs text-muted">{t("undated.more", { shown: data.undated.rows.length })}</p> : null}
          </details>
        </Card>
      ) : null}
    </div>
  );
}

function Legend({ label, statusLabel }: { label: string; statusLabel: (s: OrderStatus) => string }) {
  return (
    <div className="hidden flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted sm:flex" aria-label={label} role="note">
      {LEGEND.map((s) => (
        <span key={s} className="inline-flex items-center gap-1.5">
          <span className={cn("size-2 rounded-full", STATUS_DOT[s])} aria-hidden />
          {statusLabel(s)}
        </span>
      ))}
    </div>
  );
}

async function DayAgenda({
  id,
  date,
  orders,
  settings,
  showCapacity,
  currency,
  locale,
  heading,
  isToday,
}: {
  id: string;
  date: string;
  orders: CalendarOrder[];
  settings: ScheduleSettings;
  showCapacity: boolean;
  currency: string;
  locale: string;
  heading?: boolean;
  isToday?: boolean;
}) {
  const t = await getTranslations("calendar");
  const tc = await getTranslations("common");
  const closed = settings.closedWeekdays.includes(weekdayOf(date));
  const max = showCapacity ? settings.maxOrdersPerDay : null;
  const full = max !== null && orders.length >= max;
  const dateLabel = formatDate(date, locale, { style: "long" });

  return (
    <Card className={cn("overflow-hidden", closed && "bg-surface-2/60")}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
        <h3 id={id} className={cn("flex items-center gap-2 font-semibold", heading && "text-base")}>
          <CalendarDays className="size-4 text-muted" aria-hidden />
          {heading ? t("dayTitle", { date: dateLabel }) : dateLabel}
          {isToday ? <Badge tone="primary">{tc("today")}</Badge> : null}
        </h3>
        <span className="flex items-center gap-2 text-sm">
          {closed ? <Badge tone="neutral">{t("closed")}</Badge> : null}
          <span className={cn("num", full ? "font-semibold text-danger-text" : "text-muted")}>
            {max !== null ? t("capacityLabel", { count: orders.length, max }) : t("ordersCount", { count: orders.length })}
          </span>
        </span>
      </div>
      {closed || full ? (
        <p className="flex items-center gap-2 border-b border-border bg-warning-soft/60 px-4 py-2 text-xs text-warning-text">
          <TriangleAlert className="size-3.5 shrink-0" aria-hidden />
          {closed ? t("closedDay") : t("fullDay", { max: max ?? 0 })}
        </p>
      ) : null}
      {orders.length === 0 ? (
        <p className="px-4 py-4 text-sm text-muted">{t("noOrdersDay")}</p>
      ) : (
        <ul className="divide-y divide-border">
          {orders.map((o) => (
            <li key={o.id}>
              <Link href={`/app/orders/${o.id}`} className="flex min-h-14 items-start gap-3 px-4 py-2.5 hover:bg-surface-2/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
                <span className="num w-20 shrink-0 pt-0.5 text-xs text-muted sm:w-24">{o.deliverySlot ?? t("anyTime")}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className={cn("size-2 shrink-0 rounded-full", STATUS_DOT[o.status])} aria-hidden />
                    <span className="num text-sm font-semibold">{o.orderNumber}</span>
                    <span className="truncate text-sm">{o.customerName ?? ""}</span>
                  </span>
                  {o.itemsSummary ? <span className="line-clamp-1 text-xs text-muted">{o.itemsSummary}</span> : null}
                  <span className="mt-1 flex flex-wrap items-center gap-1.5">
                    <OrderStatusBadge status={o.status} />
                    {o.totalMinor !== null ? <PaymentStatusBadge status={o.paymentStatus} /> : null}
                    {o.area ? <span className="text-xs text-muted">{areaLabel(o.area, locale)}</span> : null}
                  </span>
                </span>
                {o.totalMinor !== null ? <Money minor={o.totalMinor} currency={currency} locale={locale} className="shrink-0 text-sm font-medium" /> : null}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
