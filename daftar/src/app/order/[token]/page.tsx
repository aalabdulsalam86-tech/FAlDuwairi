import type { Metadata } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { CalendarClock, Check, CircleX, CreditCard, MapPin, Store } from "lucide-react";
import { getPublicOrder, isTokenShape, type PublicOrder } from "@/server/services/public-pages";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Money } from "@/components/app/money";
import { formatDate, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { OrderStatus } from "@/lib/finance";
import { PublicShell, TooManyRequests, publicRateOk } from "@/app/invoice/[token]/_components/public-shell";

export const dynamic = "force-dynamic";

const load = cache(async (token: string) => {
  if (!isTokenShape(token)) return { state: "missing" as const };
  if (!(await publicRateOk("order"))) return { state: "limited" as const };
  const data = await getPublicOrder(token);
  return data ? { state: "ok" as const, data } : { state: "missing" as const };
});

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params;
  const t = await getTranslations("publicPages.order");
  const r = await load(token);
  return {
    title: r.state === "ok" ? t("title", { number: r.data.orderNumber }) : undefined,
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
}

type Stage = "received" | "confirmed" | "preparing" | "ready" | "out_for_delivery" | "delivered" | "picked_up";

/** Customer-friendly steps; each order status maps to the step it has reached. */
function stagesFor(o: PublicOrder): { stage: Stage; statuses: OrderStatus[] }[] {
  const finalStage: Stage = o.fulfillment === "pickup" ? "picked_up" : "delivered";
  return [
    { stage: "received", statuses: ["pending"] },
    { stage: "confirmed", statuses: ["confirmed"] },
    { stage: "preparing", statuses: ["preparing"] },
    { stage: "ready", statuses: ["ready"] },
    ...(o.fulfillment === "delivery" ? [{ stage: "out_for_delivery" as Stage, statuses: ["out_for_delivery" as OrderStatus] }] : []),
    { stage: finalStage, statuses: ["completed"] },
  ];
}

export default async function PublicOrderPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const r = await load(token);
  if (r.state === "limited") return <TooManyRequests />;
  if (r.state === "missing") notFound();
  const o = r.data;
  const t = await getTranslations("publicPages.order");
  const locale = await getLocale();
  const tz = o.business.timezone;
  const currency = o.business.currency;
  const stopped = o.status === "cancelled" || o.status === "returned";
  const stages = stagesFor(o);
  const order: OrderStatus[] = ["pending", "confirmed", "preparing", "ready", "out_for_delivery", "completed"];
  const reachedRank = order.indexOf(o.status);
  const currentIndex = stopped
    ? -1
    : stages.reduce((acc, s, i) => (s.statuses.some((st) => order.indexOf(st) <= reachedRank) ? i : acc), 0);
  const reachedAt = (statuses: OrderStatus[]) => {
    const h = o.history.find((x) => statuses.includes(x.status));
    return h ? formatDateTime(h.at, locale, tz) : null;
  };

  const amountRow = (label: string, minor: number, opts: { strong?: boolean; negative?: boolean } = {}) => (
    <div className={cn("flex items-center justify-between gap-3 py-1 text-sm", opts.strong && "text-base font-bold")}>
      <span className={opts.strong ? "" : "text-muted"}>{label}</span>
      <Money minor={opts.negative ? -minor : minor} currency={currency} locale={locale} />
    </div>
  );

  return (
    <PublicShell business={o.business}>
      <div className="mb-5">
        <h1 className="text-xl font-bold sm:text-2xl">{t("heading")}</h1>
        <p className="mt-1 text-sm text-muted">
          {t("from", { business: o.business.name })} · {t("orderNumber")} <span className="num font-medium text-foreground">{o.orderNumber}</span>
        </p>
      </div>

      <div className="flex flex-col gap-4">
        <Card>
          <CardHeader>
            <CardTitle>{t("status")}</CardTitle>
          </CardHeader>
          <CardContent>
            {stopped ? (
              <p role="status" className="flex items-center gap-2 rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-text">
                <CircleX className="size-4 shrink-0" aria-hidden />
                {o.status === "cancelled" ? t("cancelled") : t("returned")}
              </p>
            ) : (
              <ol className="flex flex-col gap-0">
                {stages.map((s, i) => {
                  const done = i <= currentIndex;
                  const current = i === currentIndex;
                  const at = done ? reachedAt(s.statuses) : null;
                  return (
                    <li key={s.stage} className="relative flex gap-3 pb-4 last:pb-0" aria-current={current ? "step" : undefined}>
                      {i < stages.length - 1 ? (
                        <span className={cn("absolute start-[11px] top-6 h-[calc(100%-1rem)] w-0.5", i < currentIndex ? "bg-primary" : "bg-border")} aria-hidden />
                      ) : null}
                      <span
                        className={cn(
                          "relative z-[1] flex size-6 shrink-0 items-center justify-center rounded-full border-2",
                          done ? "border-primary bg-primary text-primary-foreground" : "border-border-strong bg-surface",
                          current && "ring-4 ring-primary/20",
                        )}
                        aria-hidden
                      >
                        {done ? <Check className="size-3.5" /> : null}
                      </span>
                      <div className="min-w-0">
                        <p className={cn("text-sm", current ? "font-bold" : done ? "font-medium" : "text-muted")}>{t(`stages.${s.stage}`)}</p>
                        {at ? <p className="num text-xs text-muted">{at}</p> : null}
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </CardContent>
        </Card>

        {o.fulfillment !== "none" ? (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                {o.fulfillment === "delivery" ? <MapPin className="size-[18px] text-muted" aria-hidden /> : <Store className="size-[18px] text-muted" aria-hidden />}
                {o.fulfillment === "delivery" ? t("delivery") : t("pickup")}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="flex items-center gap-2 text-sm">
                <CalendarClock className="size-4 text-muted" aria-hidden />
                <span className="text-muted">{t("when")}:</span>
                {o.deliveryDate ? (
                  <span>
                    {formatDate(o.deliveryDate, locale, { style: "long" })}
                    {o.deliverySlot ? <span className="num ms-1">· {o.deliverySlot}</span> : null}
                  </span>
                ) : (
                  <span>{t("noDate")}</span>
                )}
              </p>
            </CardContent>
          </Card>
        ) : null}

        <Card>
          <CardHeader>
            <CardTitle>{t("items")}</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col divide-y divide-border">
              {o.items.map((i, idx) => (
                <li key={idx} className="flex items-start justify-between gap-3 py-2.5 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium">
                      <span className="num">{i.quantity} ×</span> <bdi>{i.name}</bdi>
                    </p>
                    {i.options ? <p className="text-muted"><bdi>{i.options}</bdi></p> : null}
                  </div>
                  <Money minor={i.lineSubtotalMinor} currency={currency} locale={locale} />
                </li>
              ))}
            </ul>
            <div className="mt-3 border-t border-border pt-3">
              {amountRow(t("subtotal"), o.subtotalMinor)}
              {o.discountMinor ? amountRow(t("discount"), o.discountMinor, { negative: true }) : null}
              {o.deliveryFeeMinor ? amountRow(t("deliveryFee"), o.deliveryFeeMinor) : null}
              {o.taxMinor ? amountRow(t("tax"), o.taxMinor) : null}
              {amountRow(t("total"), o.totalMinor, { strong: true })}
              {o.paidMinor ? amountRow(t("paid"), o.paidMinor) : null}
              {!stopped && o.outstandingMinor > 0 ? (
                <div className="mt-1 flex items-center justify-between gap-3 rounded-md bg-surface-2 px-3 py-2">
                  <span className="font-semibold">{t("outstanding")}</span>
                  <Money minor={o.outstandingMinor} currency={currency} locale={locale} className="font-bold" />
                </div>
              ) : !stopped && o.totalMinor > 0 ? (
                <p className="mt-2 flex items-center gap-2 rounded-md bg-success-soft px-3 py-2 text-sm text-success">
                  <Check className="size-4" aria-hidden />
                  {t("fullyPaid")}
                </p>
              ) : null}
            </div>
            {o.paymentLink && !stopped ? (
              <div className="mt-4 flex flex-col gap-1">
                <Button asChild size="lg">
                  <a href={o.paymentLink} target="_blank" rel="noopener noreferrer">
                    <CreditCard />
                    {t("payNow")}
                  </a>
                </Button>
                <p className="text-center text-xs text-muted">{t("payHint", { business: o.business.name })}</p>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </PublicShell>
  );
}
