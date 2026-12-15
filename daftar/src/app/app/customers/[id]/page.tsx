import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { ArrowRight } from "lucide-react";
import { can, requireBusiness } from "@/server/context";
import { getCustomer, listTags } from "@/server/services/customers";
import { listOrders } from "@/server/services/orders";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Money } from "@/components/app/money";
import { OrderStatusBadge, PaymentStatusBadge } from "@/components/app/status-badge";
import { Pagination } from "@/components/app/pagination";
import { formatDate } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import type { Segment } from "@/lib/validation/customer";
import { addressToValues, type CustomerFormValues } from "../_components/form-values";
import { CustomerActions } from "./_components/customer-actions";
import { AddressesPanel } from "./_components/addresses-panel";
import { TagsPanel } from "./_components/tags-panel";
import { NotesPanel } from "./_components/notes-panel";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  void params;
  const t = await getTranslations("customers");
  return { title: t("title") };
}

const SEGMENT_TONE: Record<Segment, BadgeProps["tone"]> = {
  new: "info",
  repeat: "primary",
  frequent: "primary",
  high_value: "gold",
  inactive: "neutral",
  has_balance: "danger",
};

export default async function CustomerDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const ctx = await requireBusiness("customers.read");
  const customer = await getCustomer(ctx, id);
  if (!customer) notFound();
  const t = await getTranslations("customers");
  const locale = await getLocale();
  const currency = ctx.business.currency;
  const tz = ctx.business.timezone;
  const canWrite = can(ctx, "customers.write");
  const showOrders = can(ctx, "orders.read");
  const [orders, allTags] = await Promise.all([
    showOrders ? listOrders(ctx, { customerId: customer.id, status: "all", page: typeof sp.page === "string" ? sp.page : 1, pageSize: 10 }) : null,
    canWrite ? listTags(ctx) : Promise.resolve([]),
  ]);
  const money = customer.canSeeMoney;
  const s = customer.stats;
  const defaultAddress = customer.addresses.find((a) => a.isDefault) ?? customer.addresses[0] ?? null;
  const formValues: CustomerFormValues = {
    name: customer.name,
    phone: customer.phone ?? "",
    whatsapp: customer.whatsapp ?? "",
    instagram: customer.instagram?.replace(/^@+/, "") ?? "",
    email: customer.email ?? "",
    preferredLanguage: customer.preferredLanguage,
    marketingConsent: customer.marketingConsent,
    notes: customer.notes ?? "",
    address: addressToValues(defaultAddress, locale),
  };

  const stat = (label: string, value: React.ReactNode, hint?: string) => (
    <div className="rounded-lg border border-border bg-surface p-3 shadow-[var(--shadow-card)]">
      <p className="text-xs text-muted" title={hint}>
        {label}
      </p>
      <p className="num mt-1 text-lg font-bold">{value}</p>
    </div>
  );
  const date = (d: string | null) => (d ? formatDate(d, locale) : t("detail.stats.none"));

  return (
    <div className="mx-auto max-w-6xl">
      <Link href="/app/customers" className="mb-1 inline-flex min-h-11 items-center gap-1 text-sm text-muted hover:text-foreground">
        <ArrowRight className="size-4 ltr:rotate-180" />
        {t("detail.back")}
      </Link>
      <div className="mb-4">
        <h1 className="flex flex-wrap items-center gap-2 text-xl font-bold sm:text-2xl">
          {customer.name}
          {customer.segments.map((seg) => (
            <Badge key={seg} tone={SEGMENT_TONE[seg]}>
              {t(`segmentBadge.${seg}`)}
            </Badge>
          ))}
        </h1>
        <p className="mt-1 text-sm text-muted">
          {t("detail.since", { date: formatDate(customer.createdAt, locale, { timeZone: tz }) })}
          {customer.createdByName ? ` · ${t("detail.addedBy", { name: customer.createdByName })}` : ""}
        </p>
      </div>

      <div className="mb-5">
        <CustomerActions
          customer={{ id: customer.id, name: customer.name, phone: customer.phone, whatsapp: customer.whatsapp, instagram: customer.instagram, email: customer.email }}
          formValues={formValues}
          canWrite={canWrite}
          canCreateOrder={can(ctx, "orders.write")}
        />
      </div>

      <section aria-label={t("detail.stats.orders")} className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {stat(t("detail.stats.orders"), s.orderCount)}
        {money ? stat(t("detail.stats.spent"), <Money minor={s.totalSpentMinor} currency={currency} locale={locale} />, t("detail.stats.spentHint")) : null}
        {money ? stat(t("detail.stats.average"), s.averageOrderMinor === null ? t("detail.stats.none") : <Money minor={s.averageOrderMinor} currency={currency} locale={locale} />) : null}
        {money
          ? stat(
              t("detail.stats.outstanding"),
              <Money minor={s.outstandingMinor} currency={currency} locale={locale} className={s.outstandingMinor && s.outstandingMinor > 0 ? "text-danger-text" : ""} />,
            )
          : null}
        {stat(t("detail.stats.firstOrder"), date(s.firstOrderDate))}
        {stat(t("detail.stats.lastOrder"), date(s.lastOrderDate))}
      </section>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-4">
          {orders ? (
            <Card>
              <CardHeader>
                <CardTitle>{t("detail.orderHistory")}</CardTitle>
                {orders.total > 0 ? (
                  <Link href={`/app/orders?customer=${customer.id}`} className="inline-flex min-h-11 items-center text-sm font-medium text-primary hover:underline">
                    {t("detail.viewAllOrders")}
                  </Link>
                ) : null}
              </CardHeader>
              <CardContent>
                {orders.rows.length === 0 ? (
                  <p className="text-sm text-muted">{t("detail.noOrders")}</p>
                ) : (
                  <ul className="flex flex-col divide-y divide-border">
                    {orders.rows.map((o) => (
                      <li key={o.id}>
                        <Link href={`/app/orders/${o.id}`} className="flex min-h-11 items-center justify-between gap-3 py-2.5 hover:bg-surface-2/60">
                          <div className="min-w-0">
                            <p className="num font-semibold text-primary">{o.orderNumber}</p>
                            <p className="truncate text-xs text-muted">
                              <span className="num">{formatDate(o.orderDate, locale)}</span>
                              {o.itemsSummary ? ` · ${o.itemsSummary}` : ""}
                            </p>
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-1">
                            {o.totalMinor !== null ? <Money minor={o.totalMinor} currency={currency} locale={locale} className="font-medium" /> : null}
                            <div className="flex flex-wrap justify-end gap-1">
                              <OrderStatusBadge status={o.status} />
                              {o.totalMinor !== null ? <PaymentStatusBadge status={o.paymentStatus} /> : null}
                            </div>
                          </div>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
                <Pagination page={orders.page} pages={orders.pages} basePath={`/app/customers/${customer.id}`} params={sp} />
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>{t("detail.notesLog")}</CardTitle>
            </CardHeader>
            <CardContent>
              <NotesPanel customerId={customer.id} notes={customer.notesLog} canWrite={canWrite} timeZone={tz} />
            </CardContent>
          </Card>
        </div>

        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle>{t("detail.contact")}</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="flex flex-col gap-2 text-sm">
                <Row label={t("form.phone")}>
                  {customer.phone ? (
                    <span className="num" dir="ltr">
                      {formatPhone(customer.phone)}
                    </span>
                  ) : (
                    <span className="text-muted">{t("detail.noPhone")}</span>
                  )}
                </Row>
                {customer.whatsapp && customer.whatsapp !== customer.phone ? (
                  <Row label={t("form.whatsapp")}>
                    <span className="num" dir="ltr">
                      {formatPhone(customer.whatsapp)}
                    </span>
                  </Row>
                ) : null}
                {customer.instagram ? (
                  <Row label={t("form.instagram")}>
                    <span dir="ltr">@{customer.instagram.replace(/^@+/, "")}</span>
                  </Row>
                ) : null}
                {customer.email ? (
                  <Row label={t("form.email")}>
                    <span dir="ltr" className="break-all">
                      {customer.email}
                    </span>
                  </Row>
                ) : null}
                <Row label={t("detail.language")}>{customer.preferredLanguage === "en" ? t("form.languageEn") : t("form.languageAr")}</Row>
                <Row label={t("detail.consent")}>
                  {customer.marketingConsent && customer.marketingConsentAt
                    ? t("detail.consentYes", { date: formatDate(customer.marketingConsentAt, locale, { timeZone: tz }) })
                    : t("detail.consentNo")}
                </Row>
              </dl>
              {customer.notes ? (
                <div className="mt-3 rounded-md bg-surface-2 px-3 py-2 text-sm">
                  <p className="text-xs text-muted">{t("detail.fixedNotes")}</p>
                  <p className="whitespace-pre-line">{customer.notes}</p>
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t("detail.addresses")}</CardTitle>
            </CardHeader>
            <CardContent>
              <AddressesPanel customerId={customer.id} addresses={customer.addresses} canWrite={canWrite} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t("detail.tags")}</CardTitle>
            </CardHeader>
            <CardContent>
              <TagsPanel customerId={customer.id} tags={customer.tags} allTags={allTags.map(({ id: tagId, name }) => ({ id: tagId, name }))} canWrite={canWrite} />
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="text-muted">{label}</dt>
      <dd className="text-end">{children}</dd>
    </div>
  );
}
