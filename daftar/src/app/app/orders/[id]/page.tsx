import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { ArrowRight, CalendarClock, Gift, MapPin, Phone, Store, TriangleAlert, UserRound } from "lucide-react";
import { can, requireBusiness } from "@/server/context";
import { getOrder, statusTargets } from "@/server/services/orders";
import { getTemplates } from "@/server/services/messages";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Money } from "@/components/app/money";
import { OrderStatusBadge, PaymentStatusBadge } from "@/components/app/status-badge";
import { formatDate, formatDateTime } from "@/lib/format";
import { formatAddress, mapsLink } from "@/lib/kuwait/areas";
import { formatPhone } from "@/lib/phone";
import { renderTemplate, TEMPLATE_KEYS } from "@/lib/whatsapp";
import { toDecimalString } from "@/lib/money";
import { EDITABLE_STATUSES } from "@/lib/validation/order";
import { OrderActions } from "./_components/order-actions";
import { PaymentPanel } from "./_components/payment-panel";
import { WhatsAppMenu, type PreparedMessage } from "./_components/whatsapp-menu";
// [documents] invoice + tracking link buttons (owned by the invoices module)
import { getOrderShareLinks } from "@/server/services/public-pages";
import { OrderDocuments } from "@/app/app/invoices/_components/order-documents";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const t = await getTranslations("orders");
  void params;
  return { title: t("detail.title") };
}

export default async function OrderDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const ctx = await requireBusiness();
  if (!can(ctx, "orders.read") && !can(ctx, "orders.read_assigned")) notFound();
  const order = await getOrder(ctx, id);
  if (!order) notFound();
  const t = await getTranslations("orders");
  const ts = await getTranslations("statuses");
  const tw = await getTranslations("orders.whatsapp");
  const locale = await getLocale();
  const currency = ctx.business.currency;
  const tz = ctx.business.timezone;
  const editable = (EDITABLE_STATUSES as readonly string[]).includes(order.status);
  const address = order.fulfillment === "delivery" ? order.deliveryAddress : null;
  const maps = mapsLink(address, locale);
  // [documents] existing customer links (never created here) for the WhatsApp templates and buttons
  const shareLinks = await getOrderShareLinks(ctx, order.id);

  // WhatsApp messages, prepared in the customer's language with this order's figures.
  let messages: PreparedMessage[] = [];
  if (order.canSeeMoney || can(ctx, "orders.status")) {
    const templates = await getTemplates(ctx);
    const lang = order.customerLanguage ?? ctx.business.locale;
    const amount = (minor: number) => toDecimalString(minor, currency);
    const values = {
      customer_name: order.customerName ?? (lang === "ar" ? "عميلنا العزيز" : "there"),
      order_number: order.orderNumber,
      order_total: order.canSeeMoney ? amount(order.totalMinor) : null,
      paid_amount: order.canSeeMoney ? amount(order.paidMinor - order.refundedMinor) : null,
      remaining_amount: order.outstandingMinor > 0 ? amount(order.outstandingMinor) : null,
      delivery_date: order.deliveryDate ? formatDate(order.deliveryDate, lang, { style: "long" }) : null,
      delivery_time: order.deliverySlot ?? (order.deliveryDate ? formatDate(order.deliveryDate, lang, { style: "weekday" }) : null),
      business_name: ctx.business.name,
      payment_link: order.paymentLink,
      invoice_link: shareLinks.invoiceLink, // [documents]
      tracking_link: shareLinks.trackingLink, // [documents]
    };
    const keys = TEMPLATE_KEYS.filter((k) => {
      if (k === "invoice") return false; // sent from the invoice page, which has the public link
      if (k === "payment_reminder") return order.outstandingMinor > 0;
      if (k === "out_for_delivery") return order.fulfillment === "delivery";
      return true;
    });
    messages = keys.map((k) => ({ key: k, label: tw(`templates.${k}`), text: renderTemplate(templates[k][lang], values) }));
  }

  const row = (label: string, minor: number, opts: { strong?: boolean; negative?: boolean; estimated?: boolean } = {}) => (
    <div className={`flex items-center justify-between gap-3 py-1 text-sm ${opts.strong ? "text-base font-bold" : ""}`}>
      <span className={opts.strong ? "" : "text-muted"}>
        {label}
        {opts.estimated ? <Badge tone="warning" className="ms-2">{t("detail.estimated")}</Badge> : null}
      </span>
      <Money minor={opts.negative ? -minor : minor} currency={currency} locale={locale} />
    </div>
  );

  return (
    <div className="mx-auto max-w-6xl">
      <Link href="/app/orders" className="mb-1 inline-flex min-h-11 items-center gap-1 text-sm text-muted hover:text-foreground print:hidden">
        <ArrowRight className="size-4 ltr:rotate-180" />
        {t("title")}
      </Link>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="num flex flex-wrap items-center gap-2 text-xl font-bold sm:text-2xl">
            {order.orderNumber}
            <OrderStatusBadge status={order.status} />
            {order.canSeeMoney ? <PaymentStatusBadge status={order.paymentStatus} /> : null}
            {order.priority !== "normal" ? <Badge tone={order.priority === "urgent" ? "danger" : "warning"}>{ts(`priority.${order.priority}` as never)}</Badge> : null}
          </h1>
          <p className="mt-1 text-sm text-muted">
            {t("detail.createdAt", { date: formatDateTime(order.createdAt, locale, tz) })}
            {order.createdByName ? ` · ${order.createdByName}` : ""}
            {order.channel ? ` · ${ts(`channel.${order.channel}` as never)}` : ""}
          </p>
        </div>
      </div>

      {sp.locked ? (
        <div role="status" className="mb-4 rounded-md border border-warning/30 bg-warning-soft px-3 py-2 text-sm text-warning-text">
          {t("detail.locked")}
        </div>
      ) : null}
      {order.deliveryFailedAt ? (
        <div role="status" className="mb-4 flex items-start gap-2 rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger-text">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" />
          <span>
            {t("detail.deliveryFailedAt", { date: formatDateTime(order.deliveryFailedAt, locale, tz) })}
            {order.deliveryFailureReason ? ` — ${order.deliveryFailureReason}` : ""}
          </span>
        </div>
      ) : null}

      <div className="mb-5 flex flex-wrap items-center gap-2 print:hidden">
        <OrderActions
          orderId={order.id}
          status={order.status}
          fulfillment={order.fulfillment}
          editable={editable}
          targets={statusTargets(ctx, order.status, order.driverId)}
          canWriteOrders={can(ctx, "orders.write")}
          canReportFailure={can(ctx, "orders.write") || (can(ctx, "deliveries.update") && order.driverId === ctx.userId)}
          canManageBilling={can(ctx, "billing.manage")}
        />
        {messages.length > 0 ? <WhatsAppMenu orderId={order.id} phone={order.customerPhone} messages={messages} /> : null}
        {/* [documents] */}
        <OrderDocuments ctx={ctx} order={order} invoiceId={shareLinks.invoiceId} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle>{t("detail.items")}</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="flex flex-col divide-y divide-border">
                {order.items.map((i) => (
                  <li key={i.id} className="flex items-start justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="font-medium">{i.name}</p>
                      {i.options ? <p className="text-sm text-muted">{i.options}</p> : null}
                      <p className="num text-sm text-muted">
                        {i.quantity} ×{" "}
                        {order.canSeeMoney ? <Money minor={i.unitPriceMinor} currency={currency} locale={locale} /> : null}
                        {order.canSeeCosts ? (
                          <span className="ms-2 text-xs">
                            ({t("detail.unitCost")}: {i.unitCostMinor === null ? t("detail.unknownCost") : <Money minor={i.unitCostMinor} currency={currency} locale={locale} />})
                          </span>
                        ) : null}
                      </p>
                    </div>
                    {order.canSeeMoney ? <Money minor={i.lineSubtotalMinor} currency={currency} locale={locale} className="font-medium" /> : null}
                  </li>
                ))}
              </ul>
              {order.canSeeMoney ? (
                <div className="mt-3 border-t border-border pt-3">
                  {row(t("form.subtotal"), order.subtotalMinor)}
                  {order.discountMinor ? row(t("form.discount"), order.discountMinor, { negative: true }) : null}
                  {order.deliveryFeeMinor ? row(t("form.deliveryFee"), order.deliveryFeeMinor) : null}
                  {order.taxMinor ? row(t("detail.tax"), order.taxMinor) : null}
                  {row(t("form.total"), order.totalMinor, { strong: true })}
                  {row(t("detail.paid"), order.paidMinor)}
                  {order.refundedMinor ? row(t("detail.refunded"), order.refundedMinor, { negative: true }) : null}
                  <div className="mt-1 flex items-center justify-between gap-3 rounded-md bg-surface-2 px-3 py-2">
                    <span className="font-semibold">{order.outstandingMinor < 0 ? t("detail.owedToCustomer") : t("detail.outstanding")}</span>
                    <Money
                      minor={Math.abs(order.outstandingMinor)}
                      currency={currency}
                      locale={locale}
                      className={order.outstandingMinor > 0 ? "font-bold text-danger-text" : "font-bold"}
                    />
                  </div>
                </div>
              ) : order.outstandingMinor > 0 ? (
                <div className="mt-3 flex items-center justify-between rounded-md bg-surface-2 px-3 py-2">
                  <span className="font-semibold">{t("detail.collectOnDelivery")}</span>
                  <Money minor={order.outstandingMinor} currency={currency} locale={locale} className="font-bold" />
                </div>
              ) : null}
            </CardContent>
          </Card>

          {order.canSeeCosts && order.canSeeMoney ? (
            <Card>
              <CardHeader>
                <CardTitle>{t("detail.profit")}</CardTitle>
                {order.status !== "completed" ? <span className="text-xs text-muted">{t("detail.profitNotRecognized")}</span> : null}
              </CardHeader>
              <CardContent>
                {row(t("detail.netSales"), order.netSalesMinor)}
                {row(t("detail.productCosts"), order.cogsMinor, { negative: true, estimated: !order.cogsComplete })}
                {row(t("detail.grossProfit"), order.grossProfitMinor, { strong: true, estimated: !order.cogsComplete })}
                {order.packagingCostMinor ? row(t("form.packagingCost"), order.packagingCostMinor, { negative: true }) : null}
                {order.courierCostMinor ? row(t("form.courierCost"), order.courierCostMinor, { negative: true }) : null}
                {order.processingFeeMinor ? row(t("form.processingFee"), order.processingFeeMinor, { negative: true }) : null}
                {row(t("detail.contribution"), order.contributionMinor, { strong: true, estimated: !order.cogsComplete })}
                {!order.cogsComplete ? <p className="mt-2 text-xs text-warning-text">{t("detail.missingCosts")}</p> : null}
              </CardContent>
            </Card>
          ) : null}

          {can(ctx, "payments.read") ? (
            <Card>
              <CardHeader>
                <CardTitle>{t("detail.payments")}</CardTitle>
              </CardHeader>
              <CardContent>
                <PaymentPanel
                  order={{ id: order.id, status: order.status, payments: order.payments, outstandingMinor: order.outstandingMinor, paidMinor: order.paidMinor, refundedMinor: order.refundedMinor }}
                  currency={currency}
                  timezone={tz}
                  canWrite={can(ctx, "payments.write")}
                />
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>{t("detail.history")}</CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="relative flex flex-col gap-3 border-s border-border ps-4">
                {order.history.map((h) => (
                  <li key={h.id} className="text-sm">
                    <span className="absolute -start-1.5 mt-1.5 size-3 rounded-full border-2 border-surface bg-primary" aria-hidden />
                    <p className="font-medium">{ts(`order.${h.toStatus}` as never)}</p>
                    <p className="text-xs text-muted">
                      {formatDateTime(h.createdAt, locale, tz)}
                      {h.changedByName ? ` · ${h.changedByName}` : ""}
                    </p>
                    {h.note ? <p className="text-xs text-muted">{h.note}</p> : null}
                  </li>
                ))}
              </ol>
              {order.communications.length > 0 ? (
                <div className="mt-4 border-t border-border pt-3">
                  <p className="mb-2 text-sm font-medium">{t("detail.messages")}</p>
                  <ul className="flex flex-col gap-1.5 text-xs text-muted">
                    {order.communications.map((c) => (
                      <li key={c.id}>
                        {c.templateKey ? tw(`templates.${c.templateKey}` as never) : "—"} · {tw(`actions.${c.action}` as never)} · {formatDateTime(c.createdAt, locale, tz)}
                        {c.byName ? ` · ${c.byName}` : ""}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </CardContent>
          </Card>
        </div>

        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <UserRound className="size-[18px] text-muted" />
                {t("detail.customer")}
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-2 text-sm">
              {order.customerId && can(ctx, "customers.read") ? (
                <Link href={`/app/customers/${order.customerId}`} className="font-semibold text-primary hover:underline">
                  {order.customerName}
                </Link>
              ) : (
                <p className="font-semibold">{order.customerName ?? t("detail.walkIn")}</p>
              )}
              {order.customerPhone ? (
                <a href={`tel:${order.customerPhone}`} className="num inline-flex min-h-11 items-center gap-2 ltr" dir="ltr">
                  <Phone className="size-4 text-muted" />
                  {formatPhone(order.customerPhone)}
                </a>
              ) : null}
              {order.customerNotes ? (
                <p className="rounded-md bg-surface-2 px-3 py-2">
                  <span className="block text-xs text-muted">{t("form.customerNotes")}</span>
                  {order.customerNotes}
                </p>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                {order.fulfillment === "delivery" ? <MapPin className="size-[18px] text-muted" /> : <Store className="size-[18px] text-muted" />}
                {ts(`fulfillment.${order.fulfillment}`)}
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-2 text-sm">
              {order.deliveryDate ? (
                <p className="flex items-center gap-2">
                  <CalendarClock className="size-4 text-muted" />
                  {formatDate(order.deliveryDate, locale, { style: "long" })}
                  {order.deliverySlot ? <span className="num text-muted">· {order.deliverySlot}</span> : null}
                </p>
              ) : (
                <p className="text-muted">{t("detail.noDate")}</p>
              )}
              {address ? (
                <>
                  <p>
                    {address.governorate ? `${ts(`governorate.${address.governorate}` as never)} — ` : ""}
                    {formatAddress(address, locale)}
                  </p>
                  {address.instructions ? <p className="text-muted">{address.instructions}</p> : null}
                  {maps ? (
                    <a href={maps} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1 font-medium text-primary hover:underline print:hidden">
                      <MapPin className="size-4" />
                      {t("detail.openMaps")}
                    </a>
                  ) : null}
                </>
              ) : null}
              {order.recipientName || order.giftMessage ? (
                <div className="mt-1 rounded-md bg-secondary-soft px-3 py-2">
                  <p className="flex items-center gap-2 font-medium">
                    <Gift className="size-4" />
                    {t("form.gift")}
                    {order.isAnonymousGift ? <Badge tone="neutral">{t("form.anonymousGift")}</Badge> : null}
                  </p>
                  {order.recipientName ? (
                    <p>
                      {order.recipientName}
                      {order.recipientPhone ? <span className="num ms-2 text-muted" dir="ltr">{formatPhone(order.recipientPhone)}</span> : null}
                    </p>
                  ) : null}
                  {order.giftMessage ? <p className="mt-1 whitespace-pre-line">“{order.giftMessage}”</p> : null}
                </div>
              ) : null}
            </CardContent>
          </Card>

          {order.internalNotes ? (
            <Card>
              <CardHeader>
                <CardTitle>{t("form.internalNotes")}</CardTitle>
              </CardHeader>
              <CardContent className="whitespace-pre-line text-sm">{order.internalNotes}</CardContent>
            </Card>
          ) : null}

          {order.invoices.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>{t("detail.invoices")}</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="flex flex-col gap-1 text-sm">
                  {order.invoices.map((inv) => (
                    <li key={inv.id}>
                      <Link href={`/app/invoices/${inv.id}`} className="num inline-flex min-h-11 items-center font-medium text-primary hover:underline">
                        {inv.invoiceNumber}
                      </Link>
                      <span className="ms-2 text-muted">{formatDate(inv.issueDate, locale)}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
