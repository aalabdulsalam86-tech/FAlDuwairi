import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { ChevronLeft, ChevronRight, Clock, Gift, MapPin, Phone, Store, Truck, TriangleAlert, UserRound } from "lucide-react";
import { can, requireBusiness } from "@/server/context";
import { businessToday } from "@/server/services/common";
import { listAssignees, statusTargets } from "@/server/services/orders";
import { canSeeDeliveries, listDeliveries, type DeliveryRow } from "@/server/services/schedule";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { FilterSelect } from "@/components/app/filter-select";
import { Money } from "@/components/app/money";
import { OrderStatusBadge } from "@/components/app/status-badge";
import { addDaysIso, isIsoDate } from "@/lib/finance/period";
import { formatDate } from "@/lib/format";
import { areaLabel, formatAddress, isGovernorate, mapsLink } from "@/lib/kuwait/areas";
import { formatPhone } from "@/lib/phone";
import { DatePicker } from "./_components/date-picker";
import { DeliveryActions } from "./_components/delivery-actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("calendar.deliveries");
  return { title: t("title") };
}

type SP = Record<string, string | string[] | undefined>;
const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

interface AreaGroup {
  governorate: string | null;
  area: string | null;
  rows: DeliveryRow[];
}

/** Rows arrive sorted by governorate, area, slot: group consecutive rows. */
function groupByArea(rows: DeliveryRow[]): AreaGroup[] {
  const groups: AreaGroup[] = [];
  for (const r of rows) {
    const governorate = r.deliveryAddress?.governorate ?? null;
    const area = r.deliveryAddress?.area ?? null;
    const last = groups[groups.length - 1];
    if (last && last.governorate === governorate && last.area === area) last.rows.push(r);
    else groups.push({ governorate, area, rows: [r] });
  }
  return groups;
}

export default async function DeliveriesPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const ctx = await requireBusiness();
  if (!canSeeDeliveries(ctx)) redirect("/app/dashboard?denied=1");
  const t = await getTranslations("calendar.deliveries");
  const ts = await getTranslations("statuses");
  const tcal = await getTranslations("calendar");
  const locale = await getLocale();
  const today = businessToday(ctx);
  const raw = str(sp.date);
  const date = raw && isIsoDate(raw) ? raw : today;
  const managers = can(ctx, "orders.read");
  const driver = managers ? str(sp.driver) : undefined;
  const [day, assignees] = await Promise.all([listDeliveries(ctx, date, { driver }), managers ? listAssignees(ctx) : Promise.resolve([])]);
  const currency = ctx.business.currency;
  const all = [...day.delivery, ...day.pickup];
  const totalToCollect = day.showCollect ? all.reduce((sum, r) => sum + (r.outstandingMinor ?? 0), 0) : null;

  const dayHref = (d: string) => {
    const next = new URLSearchParams();
    if (d !== today) next.set("date", d);
    if (driver) next.set("driver", driver);
    const qs = next.toString();
    return `/app/deliveries${qs ? `?${qs}` : ""}`;
  };

  const card = (r: DeliveryRow) => {
    const address = r.fulfillment === "delivery" ? r.deliveryAddress : null;
    const maps = mapsLink(address, locale);
    const line = formatAddress(address, locale);
    const targets = statusTargets(ctx, r.status, r.driverId);
    const canReportFailure = can(ctx, "orders.write") || (can(ctx, "deliveries.update") && r.driverId === ctx.userId);
    return (
      <li key={r.id}>
        <Card className="flex flex-col gap-3 p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <Link
                href={`/app/orders/${r.id}`}
                className="num inline-flex min-h-11 items-center font-semibold text-primary hover:underline"
                aria-label={t("orderLink", { number: r.orderNumber })}
              >
                {r.orderNumber}
              </Link>
              <p className="truncate font-medium">{r.customerName ?? ""}</p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1">
              <OrderStatusBadge status={r.status} />
              <span className="num inline-flex items-center gap-1 text-sm text-muted">
                <Clock className="size-3.5" aria-hidden />
                {r.deliverySlot ?? tcal("anyTime")}
              </span>
            </div>
          </div>

          {r.itemsSummary ? <p className="line-clamp-2 text-sm text-muted">{r.itemsSummary}</p> : null}

          {r.fulfillment === "delivery" ? (
            <div className="flex flex-col gap-1 text-sm">
              <p className="flex items-start gap-2">
                <MapPin className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden />
                <span>{line || <span className="text-muted">{t("noAddress")}</span>}</span>
              </p>
              {address?.instructions ? <p className="ps-6 text-muted">{address.instructions}</p> : null}
            </div>
          ) : null}

          {r.recipientName || r.recipientPhone || r.giftMessage ? (
            <div className="rounded-md bg-secondary-soft px-3 py-2 text-sm">
              <p className="flex flex-wrap items-center gap-2 font-medium">
                <Gift className="size-4" aria-hidden />
                {r.recipientName ? t("gift", { name: r.recipientName }) : t("giftNoName")}
                {r.isAnonymousGift ? <Badge tone="neutral">{t("anonymous")}</Badge> : null}
              </p>
              {r.recipientPhone ? (
                <a
                  href={`tel:${r.recipientPhone}`}
                  className="num inline-flex min-h-11 items-center gap-1.5 font-medium text-primary hover:underline"
                  dir="ltr"
                  aria-label={t("call", { name: r.recipientName ?? formatPhone(r.recipientPhone) })}
                >
                  <Phone className="size-4" aria-hidden />
                  {formatPhone(r.recipientPhone)}
                </a>
              ) : null}
              {r.giftMessage ? (
                <p className="mt-1">
                  <span className="text-muted">{t("cardMessage")}: </span>
                  {r.giftMessage}
                </p>
              ) : null}
            </div>
          ) : null}

          {r.deliveryFailureReason && r.status !== "completed" ? (
            <p className="flex items-start gap-2 rounded-md bg-warning-soft px-3 py-2 text-sm text-warning-text">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              {t("failed", { reason: r.deliveryFailureReason })}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {r.customerPhone ? (
              <Button variant="outline" asChild>
                <a href={`tel:${r.customerPhone}`} aria-label={t("call", { name: r.customerName ?? formatPhone(r.customerPhone) })}>
                  <Phone aria-hidden />
                  <span className="num" dir="ltr">
                    {formatPhone(r.customerPhone)}
                  </span>
                </a>
              </Button>
            ) : null}
            {maps ? (
              <Button variant="outline" asChild>
                <a href={maps} target="_blank" rel="noopener noreferrer" aria-label={t("openMapsLabel", { number: r.orderNumber })}>
                  <MapPin aria-hidden />
                  {t("openMaps")}
                </a>
              </Button>
            ) : null}
            {r.outstandingMinor !== null ? (
              <span className="ms-auto text-sm">
                {r.outstandingMinor > 0 ? (
                  <>
                    <span className="text-muted">{t("toCollect")}: </span>
                    <Money minor={r.outstandingMinor} currency={currency} locale={locale} className="font-semibold" />
                  </>
                ) : (
                  <Badge tone="success">{t("paidInFull")}</Badge>
                )}
              </span>
            ) : null}
          </div>

          {managers && r.fulfillment === "delivery" ? (
            <p className="flex items-center gap-1.5 text-xs text-muted">
              <UserRound className="size-3.5" aria-hidden />
              {r.driverName ? t("driverName", { name: r.driverName }) : t("unassigned")}
            </p>
          ) : null}

          <DeliveryActions
            orderId={r.id}
            orderNumber={r.orderNumber}
            fulfillment={r.fulfillment}
            status={r.status}
            targets={targets}
            canReportFailure={canReportFailure}
          />
        </Card>
      </li>
    );
  };

  const groups = groupByArea(day.delivery);

  return (
    <div>
      <PageHeader title={t("title")} description={t("description")} />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button variant="outline" size="icon" asChild>
          <Link href={dayHref(addDaysIso(date, -1))} aria-label={t("previousDay")}>
            <ChevronRight className="ltr:rotate-180" />
          </Link>
        </Button>
        <DatePicker value={date} label={t("date")} />
        <Button variant="outline" size="icon" asChild>
          <Link href={dayHref(addDaysIso(date, 1))} aria-label={t("nextDay")}>
            <ChevronLeft className="ltr:rotate-180" />
          </Link>
        </Button>
        {date !== today ? (
          <Button variant="ghost" asChild>
            <Link href={dayHref(today)}>{t("today")}</Link>
          </Button>
        ) : null}
        {managers ? (
          <FilterSelect
            param="driver"
            label={t("driver")}
            className="h-11"
            options={[
              { value: "", label: t("allDrivers") },
              { value: "none", label: t("unassigned") },
              ...assignees.map((a) => ({ value: a.userId, label: a.name })),
            ]}
          />
        ) : null}
      </div>

      <h2 className="mb-3 text-lg font-semibold">{formatDate(date, locale, { style: "long" })}</h2>

      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Card className="p-3">
          <p className="flex items-center gap-1.5 text-xs text-muted">
            <Truck className="size-3.5" aria-hidden />
            {t("deliverySection")}
          </p>
          <p className="num mt-1 text-lg font-semibold">{t("deliveriesCount", { count: day.delivery.length })}</p>
        </Card>
        <Card className="p-3">
          <p className="flex items-center gap-1.5 text-xs text-muted">
            <Store className="size-3.5" aria-hidden />
            {t("pickupSection")}
          </p>
          <p className="num mt-1 text-lg font-semibold">{t("pickupsCount", { count: day.pickup.length })}</p>
        </Card>
        {totalToCollect !== null ? (
          <Card className="col-span-2 p-3 sm:col-span-1">
            <p className="text-xs text-muted">{t("totalToCollect")}</p>
            <Money minor={totalToCollect} currency={currency} locale={locale} className="mt-1 block text-lg font-semibold" />
          </Card>
        ) : null}
      </div>

      <section aria-labelledby="deliveries-heading" className="mb-8">
        <h2 id="deliveries-heading" className="mb-3 flex items-center gap-2 text-base font-semibold">
          <Truck className="size-5 text-muted" aria-hidden />
          {t("deliverySection")}
        </h2>
        {groups.length === 0 ? (
          <EmptyState icon={<Truck />} title={t("emptyTitle")} description={t("emptyDescription")} />
        ) : (
          <div className="flex flex-col gap-6">
            {groups.map((g) => (
              <section key={`${g.governorate}-${g.area}`} aria-label={g.area ? areaLabel(g.area, locale) : t("noArea")}>
                <h3 className="mb-2 flex flex-wrap items-baseline gap-x-2 text-sm font-semibold">
                  <span>{g.area ? areaLabel(g.area, locale) : t("noArea")}</span>
                  {isGovernorate(g.governorate) ? <span className="text-xs font-normal text-muted">{ts(`governorate.${g.governorate}`)}</span> : null}
                  <span className="num text-xs font-normal text-muted">({g.rows.length})</span>
                </h3>
                <ul className="grid gap-3 lg:grid-cols-2">{g.rows.map(card)}</ul>
              </section>
            ))}
          </div>
        )}
      </section>

      <section aria-labelledby="pickups-heading">
        <h2 id="pickups-heading" className="mb-3 flex items-center gap-2 text-base font-semibold">
          <Store className="size-5 text-muted" aria-hidden />
          {t("pickupSection")}
        </h2>
        {day.pickup.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-muted">{t("noPickups")}</p>
        ) : (
          <ul className="grid gap-3 lg:grid-cols-2">{day.pickup.map(card)}</ul>
        )}
      </section>
    </div>
  );
}
