import type { Metadata } from "next";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { CalendarDays, ClipboardList, Columns3, List, Plus } from "lucide-react";
import { can, requireBusiness } from "@/server/context";
import { ATTENTION_FILTERS, listOrders, type OrderListRow } from "@/server/services/orders";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Money } from "@/components/app/money";
import { OrderStatusBadge, PaymentStatusBadge } from "@/components/app/status-badge";
import { Pagination } from "@/components/app/pagination";
import { SearchBox } from "@/components/app/search-box";
import { FilterSelect } from "@/components/app/filter-select";
import { formatDate } from "@/lib/format";
import { areaLabel } from "@/lib/kuwait/areas";
import { ORDER_STATUSES, PAYMENT_STATUSES, OPEN_ORDER_STATUSES } from "@/lib/finance";
import { CHANNELS } from "@/lib/validation/order";
import { isIsoDate } from "@/lib/finance/period";
import { cn } from "@/lib/utils";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("orders");
  return { title: t("title") };
}

type SP = Record<string, string | string[] | undefined>;
const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

export default async function OrdersPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const ctx = await requireBusiness();
  const t = await getTranslations("orders");
  const ts = await getTranslations("statuses");
  const tc = await getTranslations("common");
  const locale = await getLocale();
  const view = str(sp.view) === "kanban" ? "kanban" : "list";
  const attention = str(sp.attention);
  const from = str(sp.from);
  const to = str(sp.to);
  const result = await listOrders(ctx, {
    q: str(sp.q),
    status: view === "kanban" ? "open" : str(sp.status),
    paymentStatus: str(sp.payment),
    channel: str(sp.channel),
    attention: attention && (ATTENTION_FILTERS as readonly string[]).includes(attention) ? attention : undefined,
    from: from && isIsoDate(from) ? from : undefined,
    to: to && isIsoDate(to) ? to : undefined,
    dateField: str(sp.dateField) === "delivery" ? "delivery" : "order",
    customerId: str(sp.customer),
    productId: str(sp.product),
    sort: view === "kanban" ? "delivery" : str(sp.sort),
    page: view === "kanban" ? 1 : str(sp.page),
    pageSize: view === "kanban" ? 200 : 25,
  });
  const currency = ctx.business.currency;
  const filtered = Boolean(str(sp.q) || str(sp.status) || str(sp.payment) || str(sp.channel) || attention || from || to || str(sp.customer) || str(sp.product));
  const canWrite = can(ctx, "orders.write");

  const viewHref = (v: string) => {
    const next = new URLSearchParams();
    for (const [k, val] of Object.entries(sp)) if (typeof val === "string" && k !== "view" && k !== "page") next.set(k, val);
    if (v !== "list") next.set("view", v);
    const qs = next.toString();
    return `/app/orders${qs ? `?${qs}` : ""}`;
  };
  const attentionHref = (a: string | null) => {
    const next = new URLSearchParams();
    if (view === "kanban") next.set("view", "kanban");
    if (a) next.set("attention", a);
    const qs = next.toString();
    return `/app/orders${qs ? `?${qs}` : ""}`;
  };

  return (
    <div>
      <PageHeader
        title={t("title")}
        description={tc("showing", { count: result.total })}
        actions={
          <>
            <div className="flex rounded-md border border-border-strong p-0.5" role="group" aria-label={t("list.view")}>
              <Link
                href={viewHref("list")}
                aria-current={view === "list" ? "page" : undefined}
                className={cn("flex min-h-10 items-center gap-1.5 rounded px-3 text-sm", view === "list" ? "bg-primary-soft font-medium text-primary-soft-foreground" : "text-muted")}
              >
                <List className="size-4" />
                {t("list.viewList")}
              </Link>
              <Link
                href={viewHref("kanban")}
                aria-current={view === "kanban" ? "page" : undefined}
                className={cn("flex min-h-10 items-center gap-1.5 rounded px-3 text-sm", view === "kanban" ? "bg-primary-soft font-medium text-primary-soft-foreground" : "text-muted")}
              >
                <Columns3 className="size-4" />
                {t("list.viewBoard")}
              </Link>
              <Link href="/app/calendar" className="flex min-h-10 items-center gap-1.5 rounded px-3 text-sm text-muted">
                <CalendarDays className="size-4" />
                {t("list.viewCalendar")}
              </Link>
            </div>
            {canWrite ? (
              <Button asChild className="hidden sm:inline-flex">
                <Link href="/app/orders/new">
                  <Plus />
                  {t("newOrder")}
                </Link>
              </Button>
            ) : null}
          </>
        }
      />

      <nav aria-label={t("list.attention")} className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
        {[null, ...ATTENTION_FILTERS].map((a) => (
          <Link
            key={a ?? "all"}
            href={attentionHref(a)}
            aria-current={(attention ?? null) === a ? "true" : undefined}
            className={cn(
              "flex min-h-10 shrink-0 items-center rounded-full border px-3.5 text-sm whitespace-nowrap",
              (attention ?? null) === a ? "border-primary bg-primary text-primary-foreground" : "border-border-strong bg-surface text-foreground hover:bg-surface-2",
            )}
          >
            {a ? t(`attention.${a}`) : tc("all")}
          </Link>
        ))}
      </nav>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SearchBox placeholder={t("list.searchPlaceholder")} className="w-full sm:w-72" />
        {view === "list" ? (
          <FilterSelect
            param="status"
            label={tc("status")}
            options={[
              { value: "", label: t("list.allStatuses") },
              { value: "open", label: t("list.openOnly") },
              ...ORDER_STATUSES.map((s) => ({ value: s, label: ts(`order.${s}`) })),
            ]}
          />
        ) : null}
        {can(ctx, "payments.read") || canWrite ? (
          <FilterSelect
            param="payment"
            label={t("list.paymentStatus")}
            options={[{ value: "", label: t("list.allPayments") }, ...PAYMENT_STATUSES.map((s) => ({ value: s, label: ts(`payment.${s}`) }))]}
          />
        ) : null}
        <FilterSelect
          param="channel"
          label={t("form.channel")}
          options={[{ value: "", label: t("list.allChannels") }, ...CHANNELS.map((c) => ({ value: c, label: ts(`channel.${c}`) }))]}
        />
        {view === "list" ? (
          <FilterSelect
            param="sort"
            label={t("list.sort")}
            options={[
              { value: "", label: t("list.sortNewest") },
              { value: "oldest", label: t("list.sortOldest") },
              { value: "delivery", label: t("list.sortDelivery") },
              { value: "total_desc", label: t("list.sortTotalDesc") },
              { value: "outstanding", label: t("list.sortOutstanding") },
            ]}
          />
        ) : null}
        {filtered ? (
          <Link href={view === "kanban" ? "/app/orders?view=kanban" : "/app/orders"} className="inline-flex min-h-10 items-center px-2 text-sm text-primary hover:underline">
            {tc("clearFilters")}
          </Link>
        ) : null}
      </div>

      {result.rows.length === 0 ? (
        <Card>
          <EmptyState
            icon={<ClipboardList />}
            title={filtered ? t("list.noResults") : t("list.emptyTitle")}
            description={filtered ? t("list.noResultsHint") : t("list.emptyDescription")}
            action={
              !filtered && canWrite ? (
                <Button asChild>
                  <Link href="/app/orders/new">
                    <Plus />
                    {t("newOrder")}
                  </Link>
                </Button>
              ) : null
            }
          />
        </Card>
      ) : view === "kanban" ? (
        <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
          {OPEN_ORDER_STATUSES.map((status) => {
            const rows = result.rows.filter((r) => r.status === status);
            return (
              <section key={status} className="flex w-72 shrink-0 flex-col rounded-lg bg-surface-2/70 p-2" aria-label={ts(`order.${status}`)}>
                <h2 className="flex items-center justify-between px-1 pb-2 text-sm font-semibold">
                  {ts(`order.${status}`)}
                  <span className="num rounded-full bg-surface px-2 text-xs text-muted">{rows.length}</span>
                </h2>
                <ul className="flex flex-col gap-2">
                  {rows.map((r) => (
                    <li key={r.id}>
                      <OrderCard row={r} currency={currency} locale={locale} compact />
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      ) : (
        <>
          <ul className="flex flex-col gap-2 md:hidden">
            {result.rows.map((r) => (
              <li key={r.id}>
                <OrderCard row={r} currency={currency} locale={locale} />
              </li>
            ))}
          </ul>
          <Card className="hidden overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead className="border-b border-border text-start text-xs text-muted">
                <tr>
                  <th scope="col" className="px-4 py-3 text-start font-medium">{t("list.colOrder")}</th>
                  <th scope="col" className="px-4 py-3 text-start font-medium">{t("list.colCustomer")}</th>
                  <th scope="col" className="px-4 py-3 text-start font-medium">{t("list.colItems")}</th>
                  <th scope="col" className="px-4 py-3 text-start font-medium">{t("list.colDelivery")}</th>
                  <th scope="col" className="px-4 py-3 text-start font-medium">{tc("status")}</th>
                  <th scope="col" className="px-4 py-3 text-end font-medium">{tc("total")}</th>
                  <th scope="col" className="px-4 py-3 text-end font-medium">{t("detail.outstanding")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {result.rows.map((r) => (
                  <tr key={r.id} className="hover:bg-surface-2/60">
                    <td className="px-4 py-3">
                      <Link href={`/app/orders/${r.id}`} className="num font-semibold text-primary hover:underline">
                        {r.orderNumber}
                      </Link>
                      <div className="text-xs text-muted">{formatDate(r.orderDate, locale, { style: "short" })}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="max-w-44 truncate">{r.customerName ?? t("detail.walkIn")}</div>
                      {r.area ? <div className="text-xs text-muted">{areaLabel(r.area, locale)}</div> : null}
                    </td>
                    <td className="max-w-64 truncate px-4 py-3 text-muted">{r.itemsSummary}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {r.deliveryDate ? formatDate(r.deliveryDate, locale, { style: "weekday" }) : "—"}
                      {r.deliverySlot ? <span className="num ms-1 text-xs text-muted">{r.deliverySlot}</span> : null}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-col items-start gap-1">
                        <OrderStatusBadge status={r.status} />
                        {r.totalMinor !== null ? <PaymentStatusBadge status={r.paymentStatus} /> : null}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-end">
                      <Money minor={r.totalMinor} currency={currency} locale={locale} />
                    </td>
                    <td className="px-4 py-3 text-end">
                      <Money minor={r.outstandingMinor} currency={currency} locale={locale} className={r.outstandingMinor && r.outstandingMinor > 0 ? "font-medium text-danger-text" : "text-muted"} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <Pagination page={result.page} pages={result.pages} basePath="/app/orders" params={sp} />
        </>
      )}
    </div>
  );
}

async function OrderCard({ row: r, currency, locale, compact }: { row: OrderListRow; currency: string; locale: string; compact?: boolean }) {
  const t = await getTranslations("orders");
  return (
    <Link
      href={`/app/orders/${r.id}`}
      className="block rounded-lg border border-border bg-surface p-3 shadow-[var(--shadow-card)] transition-colors hover:border-primary/40"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="num text-sm font-semibold">{r.orderNumber}</p>
          <p className="truncate font-medium">{r.customerName ?? t("detail.walkIn")}</p>
        </div>
        {r.totalMinor !== null ? <Money minor={r.totalMinor} currency={currency} locale={locale} className="font-semibold" /> : null}
      </div>
      {r.itemsSummary ? <p className="mt-1 line-clamp-2 text-sm text-muted">{r.itemsSummary}</p> : null}
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
        {!compact ? <OrderStatusBadge status={r.status} /> : null}
        {r.totalMinor !== null ? <PaymentStatusBadge status={r.paymentStatus} /> : null}
        {r.deliveryDate ? (
          <span className="text-muted">
            {formatDate(r.deliveryDate, locale, { style: "weekday" })}
            {r.deliverySlot ? ` · ${r.deliverySlot}` : ""}
          </span>
        ) : null}
        {r.area ? <span className="text-muted">· {areaLabel(r.area, locale)}</span> : null}
        {r.priority !== "normal" ? <span className="font-medium text-danger-text">· {t(`list.priority.${r.priority}` as never)}</span> : null}
      </div>
    </Link>
  );
}
