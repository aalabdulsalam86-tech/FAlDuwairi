import type { Metadata } from "next";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Download, HandCoins, Wallet } from "lucide-react";
import { can, requireBusiness, type BusinessContext } from "@/server/context";
import { listPayments, outstandingByCustomer, type PaymentListRow } from "@/server/services/payments";
import { listOrders } from "@/server/services/orders";
import { getTemplates } from "@/server/services/messages";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Money } from "@/components/app/money";
import { Pagination } from "@/components/app/pagination";
import { SearchBox } from "@/components/app/search-box";
import { FilterSelect } from "@/components/app/filter-select";
import { UpgradePrompt } from "@/components/app/upgrade-prompt";
import { hasFeature } from "@/lib/entitlements";
import { PAYMENT_METHODS } from "@/lib/finance";
import { formatDate, formatDateTime } from "@/lib/format";
import { toDecimalString } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { renderTemplate, whatsappLink } from "@/lib/whatsapp";
import { cn } from "@/lib/utils";
import { DateRangeInputs } from "./_components/date-range-inputs";
import { RecordPaymentDialog } from "./_components/record-payment-dialog";
import { ReminderLink } from "./_components/reminder-link";
import { resolveRange, RANGE_PRESETS } from "./_lib/range";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("payments");
  return { title: t("title") };
}

type SP = Record<string, string | string[] | undefined>;
const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

export default async function PaymentsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const ctx = await requireBusiness("payments.read");
  const t = await getTranslations("payments");
  const tab = str(sp.tab) === "owed" ? "owed" : "ledger";
  const canWrite = can(ctx, "payments.write");

  if (!hasFeature(ctx.entitlements, "payments")) {
    return (
      <div>
        <PageHeader title={t("title")} description={t("description")} />
        <UpgradePrompt feature="payments" canManageBilling={can(ctx, "billing.manage")} />
      </div>
    );
  }

  const tabHref = (key: "ledger" | "owed") => (key === "owed" ? "/app/payments?tab=owed" : "/app/payments");

  return (
    <div>
      <PageHeader
        title={t("title")}
        description={t("manualNote")}
        actions={canWrite ? <RecordPaymentDialog currency={ctx.business.currency} defaultOpen={str(sp.new) === "1"} /> : null}
      />
      <nav aria-label={t("title")} className="mb-4 inline-flex h-11 items-center gap-1 rounded-lg bg-surface-2 p-1">
        {(["ledger", "owed"] as const).map((key) => (
          <Link
            key={key}
            href={tabHref(key)}
            aria-current={tab === key ? "page" : undefined}
            className={cn(
              "inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-sm font-medium",
              tab === key ? "bg-surface text-foreground shadow-sm" : "text-muted hover:text-foreground",
            )}
          >
            {key === "ledger" ? <Wallet className="size-4" /> : <HandCoins className="size-4" />}
            {t(`tabs.${key}`)}
          </Link>
        ))}
      </nav>
      {tab === "owed" ? <OwedTab ctx={ctx} /> : <LedgerTab ctx={ctx} sp={sp} />}
    </div>
  );
}

async function LedgerTab({ ctx, sp }: { ctx: BusinessContext; sp: SP }) {
  const t = await getTranslations("payments");
  const ts = await getTranslations("statuses");
  const tc = await getTranslations("common");
  const locale = await getLocale();
  const currency = ctx.business.currency;
  const tz = ctx.business.timezone;
  const range = resolveRange({ period: str(sp.period), from: str(sp.from), to: str(sp.to) }, tz, "all");
  const method = str(sp.method);
  const kind = str(sp.kind);
  const q = str(sp.q);
  const result = await listPayments(ctx, {
    q,
    method: method && (PAYMENT_METHODS as readonly string[]).includes(method) ? method : undefined,
    kind,
    from: range.from,
    to: range.to,
    page: str(sp.page),
  });
  const filtered = Boolean(q || method || kind || str(sp.period));
  const exportParams = new URLSearchParams();
  for (const k of ["q", "method", "kind", "period", "from", "to"]) {
    const v = str(sp[k]);
    if (v) exportParams.set(k, v);
  }
  const { inMinor, outMinor } = result.totals;

  return (
    <>
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          { label: t("ledger.totalIn"), minor: inMinor, cls: "text-success" },
          { label: t("ledger.totalOut"), minor: outMinor, cls: "text-danger-text" },
          { label: t("ledger.net"), minor: inMinor - outMinor, cls: "" },
        ].map((s) => (
          <Card key={s.label} className="px-4 py-3">
            <p className="text-sm text-muted">{s.label}</p>
            <Money minor={s.minor} currency={currency} locale={locale} className={cn("text-xl font-bold", s.cls)} />
          </Card>
        ))}
      </div>
      <p className="-mt-2 mb-3 text-xs text-muted">{t("ledger.totalsNote")}</p>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SearchBox placeholder={t("ledger.searchPlaceholder")} className="w-full sm:w-72" />
        <FilterSelect
          param="period"
          label={t("period.label")}
          options={RANGE_PRESETS.map((p) => ({ value: p === "all" ? "" : p, label: p === "all" ? t("period.all") : tc(`periods.${p}`) }))}
        />
        <FilterSelect
          param="method"
          label={t("ledger.colMethod")}
          options={[{ value: "", label: t("ledger.allMethods") }, ...PAYMENT_METHODS.map((m) => ({ value: m, label: ts(`method.${m}`) }))]}
        />
        <FilterSelect
          param="kind"
          label={t("ledger.colKind")}
          options={[
            { value: "", label: t("ledger.allKinds") },
            { value: "payment", label: t("ledger.kindPayment") },
            { value: "refund", label: t("ledger.kindRefund") },
          ]}
        />
        {range.preset === "custom" ? <DateRangeInputs fromLabel={tc("from")} toLabel={tc("to")} /> : null}
        {filtered ? (
          <Link href="/app/payments" className="inline-flex min-h-10 items-center px-2 text-sm text-primary hover:underline">
            {tc("clearFilters")}
          </Link>
        ) : null}
        {result.total > 0 ? (
          <Button variant="outline" size="sm" asChild className="ms-auto min-h-10">
            <a href={`/app/payments/export${exportParams.size ? `?${exportParams.toString()}` : ""}`} download>
              <Download />
              {t("ledger.exportCsv")}
            </a>
          </Button>
        ) : null}
      </div>

      {result.rows.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Wallet />}
            title={filtered ? t("ledger.noResults") : t("ledger.emptyTitle")}
            description={filtered ? t("ledger.noResultsHint") : t("ledger.emptyDescription")}
          />
        </Card>
      ) : (
        <>
          <ul className="flex flex-col gap-2 md:hidden">
            {result.rows.map((p) => (
              <li key={p.id}>
                <Card className={cn("p-3", p.status === "voided" && "opacity-70")}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-1.5 text-sm font-medium">
                        <KindBadge row={p} t={t} />
                        <span className="text-muted">{ts(`method.${p.method}` as never)}</span>
                      </p>
                      <p className="truncate">{p.customerName ?? t("owed.walkIn")}</p>
                      <p className="text-xs text-muted">
                        {formatDateTime(p.paidAt, locale, tz)}
                        {p.reference ? ` · ${p.reference}` : ""}
                      </p>
                      {p.orderId ? (
                        <Link href={`/app/orders/${p.orderId}`} className="num inline-flex min-h-11 items-center text-sm font-medium text-primary hover:underline">
                          {p.orderNumber}
                        </Link>
                      ) : null}
                    </div>
                    <PaymentAmount row={p} currency={currency} locale={locale} />
                  </div>
                </Card>
              </li>
            ))}
          </ul>
          <Card className="hidden overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead className="border-b border-border text-xs text-muted">
                <tr>
                  <th scope="col" className="px-4 py-3 text-start font-medium">{t("ledger.colDate")}</th>
                  <th scope="col" className="px-4 py-3 text-start font-medium">{t("ledger.colOrder")}</th>
                  <th scope="col" className="px-4 py-3 text-start font-medium">{t("ledger.colCustomer")}</th>
                  <th scope="col" className="px-4 py-3 text-start font-medium">{t("ledger.colKind")}</th>
                  <th scope="col" className="px-4 py-3 text-start font-medium">{t("ledger.colMethod")}</th>
                  <th scope="col" className="px-4 py-3 text-start font-medium">{t("ledger.colRecordedBy")}</th>
                  <th scope="col" className="px-4 py-3 text-end font-medium">{t("ledger.colAmount")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {result.rows.map((p) => (
                  <tr key={p.id} className={cn("hover:bg-surface-2/60", p.status === "voided" && "text-muted")}>
                    <td className="px-4 py-3 whitespace-nowrap">{formatDateTime(p.paidAt, locale, tz)}</td>
                    <td className="px-4 py-3">
                      {p.orderId ? (
                        <Link href={`/app/orders/${p.orderId}`} className="num font-semibold text-primary hover:underline">
                          {p.orderNumber}
                        </Link>
                      ) : (
                        <span className="text-muted">{t("ledger.noOrder")}</span>
                      )}
                      {p.reference ? <div className="max-w-40 truncate text-xs text-muted" dir="auto">{p.reference}</div> : null}
                    </td>
                    <td className="max-w-48 truncate px-4 py-3">{p.customerName ?? t("owed.walkIn")}</td>
                    <td className="px-4 py-3">
                      <KindBadge row={p} t={t} />
                    </td>
                    <td className="px-4 py-3">{ts(`method.${p.method}` as never)}</td>
                    <td className="max-w-36 truncate px-4 py-3 text-muted">{p.recordedByName ?? "—"}</td>
                    <td className="px-4 py-3 text-end">
                      <PaymentAmount row={p} currency={currency} locale={locale} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <Pagination page={result.page} pages={result.pages} basePath="/app/payments" params={sp} />
        </>
      )}
    </>
  );
}

function KindBadge({ row, t }: { row: PaymentListRow; t: Awaited<ReturnType<typeof getTranslations<"payments">>> }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <Badge tone={row.kind === "refund" ? "warning" : "success"}>{row.kind === "refund" ? t("ledger.refund") : t("ledger.payment")}</Badge>
      {row.status === "voided" ? <Badge tone="danger">{t("ledger.voided")}</Badge> : null}
    </span>
  );
}

function PaymentAmount({ row, currency, locale }: { row: PaymentListRow; currency: string; locale: string }) {
  return (
    <Money
      minor={row.kind === "refund" ? -row.amountMinor : row.amountMinor}
      currency={currency}
      locale={locale}
      className={cn("font-semibold", row.status === "voided" && "line-through", row.status !== "voided" && row.kind === "refund" && "text-danger-text")}
    />
  );
}

async function OwedTab({ ctx }: { ctx: BusinessContext }) {
  const t = await getTranslations("payments");
  const locale = await getLocale();
  const currency = ctx.business.currency;
  const lang = ctx.business.locale;
  const tMsg = await getTranslations({ locale: lang, namespace: "payments" });
  const [owed, unpaid, templates] = await Promise.all([
    outstandingByCustomer(ctx, 100),
    listOrders(ctx, { attention: "unpaid", sort: "outstanding", pageSize: 500 }),
    getTemplates(ctx),
  ]);
  const total = owed.reduce((n, r) => n + r.outstandingMinor, 0);

  if (owed.length === 0) {
    return (
      <Card>
        <EmptyState icon={<HandCoins />} title={t("owed.emptyTitle")} description={t("owed.emptyDescription")} />
      </Card>
    );
  }

  const rows = owed.map((r) => {
    // Orders behind this balance: by customer, or (no saved customer) the single order with the same name/phone/amount.
    const orders = r.customerId
      ? unpaid.rows.filter((o) => o.customerId === r.customerId)
      : unpaid.rows
          .filter((o) => !o.customerId && o.customerName === r.customerName && o.customerPhone === r.customerPhone && o.outstandingMinor === r.outstandingMinor)
          .slice(0, 1);
    const text = renderTemplate(templates.payment_reminder[lang], {
      customer_name: r.customerName ?? tMsg("owed.dearCustomer"),
      order_number: orders.length > 0 ? orders.slice(0, 5).map((o) => o.orderNumber).join(lang === "ar" ? "، " : ", ") : null,
      remaining_amount: toDecimalString(r.outstandingMinor, currency),
      business_name: ctx.business.name,
      payment_link: null,
    });
    const name = r.customerName ?? t("owed.walkIn");
    return {
      key: r.customerId ?? orders[0]?.id ?? `${r.customerName}-${r.customerPhone}-${r.oldestOrderDate}`,
      name,
      phone: r.customerPhone,
      orders: r.orders,
      amount: r.outstandingMinor,
      oldest: r.oldestOrderDate,
      waHref: whatsappLink(r.customerPhone, text),
      logOrderId: orders.length === 1 ? orders[0]!.id : null,
      ordersHref: r.customerId ? `/app/orders?customer=${r.customerId}&attention=unpaid` : orders[0] ? `/app/orders/${orders[0].id}` : null,
    };
  });

  return (
    <>
      <Card className="mb-4 flex flex-wrap items-end justify-between gap-3 px-4 py-3">
        <div>
          <p className="text-sm text-muted">{t("owed.totalOwed")}</p>
          <Money minor={total} currency={currency} locale={locale} className="text-2xl font-bold text-danger-text" />
        </div>
        <p className="text-sm text-muted">{t("owed.customers", { count: owed.length })}</p>
      </Card>
      <p className="mb-3 text-sm text-muted">
        {t("owed.intro")} {t("owed.remindHint")}
      </p>
      <ul className="flex flex-col gap-2 md:hidden">
        {rows.map((r) => (
          <li key={r.key}>
            <Card className="p-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-semibold">{r.name}</p>
                  {r.phone ? (
                    <a href={`tel:${r.phone}`} dir="ltr" className="num inline-flex min-h-11 items-center text-sm text-muted">
                      {formatPhone(r.phone)}
                    </a>
                  ) : null}
                  <p className="text-xs text-muted">
                    {t("owed.ordersCount", { count: r.orders })} · {t("owed.since", { date: formatDate(r.oldest, locale) })}
                  </p>
                </div>
                <Money minor={r.amount} currency={currency} locale={locale} className="font-bold text-danger-text" />
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                <ReminderLink href={r.waHref} orderId={r.logOrderId} label={t("owed.remind")} ariaLabel={t("owed.remindLabel", { name: r.name })} />
                {r.ordersHref ? (
                  <Button variant="ghost" size="sm" asChild className="min-h-11">
                    <Link href={r.ordersHref} aria-label={t("owed.viewOrdersLabel", { name: r.name })}>
                      {t("owed.viewOrders")}
                    </Link>
                  </Button>
                ) : null}
              </div>
            </Card>
          </li>
        ))}
      </ul>
      <Card className="hidden overflow-x-auto md:block">
        <CardContent className="p-0 sm:p-0">
          <table className="w-full text-sm">
            <thead className="border-b border-border text-xs text-muted">
              <tr>
                <th scope="col" className="px-4 py-3 text-start font-medium">{t("owed.colCustomer")}</th>
                <th scope="col" className="px-4 py-3 text-start font-medium">{t("owed.colOrders")}</th>
                <th scope="col" className="px-4 py-3 text-start font-medium">{t("owed.colOldest")}</th>
                <th scope="col" className="px-4 py-3 text-end font-medium">{t("owed.colAmount")}</th>
                <th scope="col" className="px-4 py-3 text-end font-medium">
                  <span className="sr-only">{t("owed.remind")}</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((r) => (
                <tr key={r.key} className="hover:bg-surface-2/60">
                  <td className="px-4 py-3">
                    <div className="max-w-56 truncate font-medium">{r.name}</div>
                    {r.phone ? (
                      <a href={`tel:${r.phone}`} dir="ltr" className="num text-xs text-muted hover:underline">
                        {formatPhone(r.phone)}
                      </a>
                    ) : null}
                  </td>
                  <td className="px-4 py-3">{t("owed.ordersCount", { count: r.orders })}</td>
                  <td className="px-4 py-3 whitespace-nowrap">{formatDate(r.oldest, locale)}</td>
                  <td className="px-4 py-3 text-end">
                    <Money minor={r.amount} currency={currency} locale={locale} className="font-bold text-danger-text" />
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-2">
                      <ReminderLink href={r.waHref} orderId={r.logOrderId} label={t("owed.remind")} ariaLabel={t("owed.remindLabel", { name: r.name })} />
                      {r.ordersHref ? (
                        <Button variant="ghost" size="sm" asChild>
                          <Link href={r.ordersHref} aria-label={t("owed.viewOrdersLabel", { name: r.name })}>
                            {t("owed.viewOrders")}
                          </Link>
                        </Button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </>
  );
}
