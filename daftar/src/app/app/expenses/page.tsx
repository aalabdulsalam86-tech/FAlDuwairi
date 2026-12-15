import type { Metadata } from "next";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Download, Paperclip, Receipt, Repeat } from "lucide-react";
import { can, requireBusiness, type BusinessContext } from "@/server/context";
import { businessToday } from "@/server/services/common";
import {
  listExpenseCategories,
  listExpenses,
  listRecurringExpenses,
  receiptsEnabled,
  type ExpenseCategory,
  type ExpenseRow,
} from "@/server/services/expenses";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Money } from "@/components/app/money";
import { Pagination } from "@/components/app/pagination";
import { SearchBox } from "@/components/app/search-box";
import { FilterSelect } from "@/components/app/filter-select";
import { UpgradePrompt } from "@/components/app/upgrade-prompt";
import { hasFeature } from "@/lib/entitlements";
import { PAYMENT_METHODS } from "@/lib/finance";
import { formatDate } from "@/lib/format";
import { toDecimalString } from "@/lib/money";
import { cn } from "@/lib/utils";
import { DateRangeInputs } from "../payments/_components/date-range-inputs";
import { RANGE_PRESETS, resolveRange } from "../payments/_lib/range";
import { AddExpenseButton, ExpenseRowActions } from "./_components/expense-buttons";
import { CategoriesDialog } from "./_components/categories-dialog";
import { AddRecurringButton, RecurringRowActions } from "./_components/recurring";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("expenses");
  return { title: t("title") };
}

type SP = Record<string, string | string[] | undefined>;
const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const ctx = await requireBusiness("expenses.read");
  const t = await getTranslations("expenses");
  const tab = str(sp.tab) === "recurring" ? "recurring" : "expenses";

  if (!hasFeature(ctx.entitlements, "expenses")) {
    return (
      <div>
        <PageHeader title={t("title")} description={t("description")} />
        <UpgradePrompt feature="expenses" canManageBilling={can(ctx, "billing.manage")} />
      </div>
    );
  }

  const canWrite = can(ctx, "expenses.write");
  const categories = await listExpenseCategories(ctx, { includeArchived: true });
  const shared = {
    categories: categories.map((c) => ({ id: c.id, nameAr: c.nameAr, nameEn: c.nameEn, kind: c.kind, isArchived: c.isArchived })),
    currency: ctx.business.currency,
    today: businessToday(ctx),
  };

  return (
    <div>
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          canWrite ? (
            <>
              <CategoriesDialog categories={categories} />
              <AddExpenseButton {...shared} receiptsEnabled={receiptsEnabled()} defaultOpen={str(sp.new) === "1"} />
            </>
          ) : null
        }
      />
      <nav aria-label={t("title")} className="mb-4 inline-flex h-11 items-center gap-1 rounded-lg bg-surface-2 p-1">
        {(["expenses", "recurring"] as const).map((key) => (
          <Link
            key={key}
            href={key === "recurring" ? "/app/expenses?tab=recurring" : "/app/expenses"}
            aria-current={tab === key ? "page" : undefined}
            className={cn(
              "inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-sm font-medium",
              tab === key ? "bg-surface text-foreground shadow-sm" : "text-muted hover:text-foreground",
            )}
          >
            {key === "expenses" ? <Receipt className="size-4" /> : <Repeat className="size-4" />}
            {t(`tabs.${key}`)}
          </Link>
        ))}
      </nav>
      {tab === "recurring" ? (
        <RecurringTab ctx={ctx} shared={shared} canWrite={canWrite} />
      ) : (
        <ExpensesTab ctx={ctx} sp={sp} categories={categories} shared={shared} canWrite={canWrite} />
      )}
    </div>
  );
}

type Shared = {
  categories: { id: string; nameAr: string; nameEn: string; kind: "operating" | "stock"; isArchived: boolean }[];
  currency: string;
  today: string;
};

async function ExpensesTab({
  ctx,
  sp,
  categories,
  shared,
  canWrite,
}: {
  ctx: BusinessContext;
  sp: SP;
  categories: ExpenseCategory[];
  shared: Shared;
  canWrite: boolean;
}) {
  const t = await getTranslations("expenses");
  const ts = await getTranslations("statuses");
  const tc = await getTranslations("common");
  const locale = await getLocale();
  const currency = ctx.business.currency;
  const range = resolveRange({ period: str(sp.period), from: str(sp.from), to: str(sp.to) }, ctx.business.timezone, "this_month");
  const method = str(sp.method);
  const q = str(sp.q);
  const category = str(sp.category);
  const result = await listExpenses(ctx, {
    q,
    category,
    method: method === "none" || (method && (PAYMENT_METHODS as readonly string[]).includes(method)) ? method : undefined,
    from: range.from,
    to: range.to,
    page: str(sp.page),
  });
  const filtered = Boolean(q || category || method || str(sp.period));
  const exportParams = new URLSearchParams();
  for (const k of ["q", "category", "method", "period", "from", "to"]) {
    const v = str(sp[k]);
    if (v) exportParams.set(k, v);
  }
  const name = (c: { nameAr: string; nameEn: string }) => (locale === "ar" ? c.nameAr : c.nameEn);
  const { totals } = result;
  const withReceipts = receiptsEnabled();
  const periodLabel =
    range.preset === "all"
      ? t("allTime")
      : range.from && range.to
        ? `${formatDate(range.from, locale, { style: "short" })} – ${formatDate(range.to, locale, { style: "short" })}`
        : tc("periods.custom");

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SearchBox placeholder={t("searchPlaceholder")} className="w-full sm:w-72" />
        <FilterSelect
          param="period"
          label={t("period")}
          options={RANGE_PRESETS.map((p) => ({ value: p === "this_month" ? "" : p, label: p === "all" ? t("allTime") : tc(`periods.${p}`) }))}
        />
        <FilterSelect
          param="category"
          label={t("col.category")}
          options={[
            { value: "", label: t("allCategories") },
            ...categories.map((c) => ({ value: c.id, label: `${name(c)}${c.kind === "stock" ? ` · ${t("stockBadge")}` : ""}` })),
          ]}
        />
        <FilterSelect
          param="method"
          label={t("col.method")}
          options={[
            { value: "", label: t("allMethods") },
            ...PAYMENT_METHODS.map((m) => ({ value: m, label: ts(`method.${m}`) })),
            { value: "none", label: t("noMethod") },
          ]}
        />
        {range.preset === "custom" ? <DateRangeInputs fromLabel={tc("from")} toLabel={tc("to")} /> : null}
        {filtered ? (
          <Link href="/app/expenses" className="inline-flex min-h-10 items-center px-2 text-sm text-primary hover:underline">
            {tc("clearFilters")}
          </Link>
        ) : null}
        {result.total > 0 ? (
          <Button variant="outline" size="sm" asChild className="ms-auto min-h-10">
            <a href={`/app/expenses/export${exportParams.size ? `?${exportParams.toString()}` : ""}`} download>
              <Download />
              {t("exportCsv")}
            </a>
          </Button>
        ) : null}
      </div>

      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card className="px-4 py-3">
          <p className="text-sm text-muted">{t("summary.total")}</p>
          <Money minor={totals.totalMinor} currency={currency} locale={locale} className="text-xl font-bold" />
          <p className="text-xs text-muted">
            {periodLabel} · {t("count", { count: result.total })}
          </p>
        </Card>
        <Card className="px-4 py-3">
          <p className="text-sm text-muted">{t("summary.operating")}</p>
          <Money minor={totals.operatingMinor} currency={currency} locale={locale} className="text-xl font-bold" />
          <p className="text-xs text-muted">{t("summary.operatingHint")}</p>
        </Card>
        <Card className="px-4 py-3">
          <p className="text-sm text-muted">{t("summary.stock")}</p>
          <Money minor={totals.stockMinor} currency={currency} locale={locale} className="text-xl font-bold" />
          <p className="text-xs text-muted">{t("summary.stockHint")}</p>
        </Card>
      </div>

      {totals.byCategory.length > 0 ? (
        <Card className="mb-4">
          <CardHeader>
            <CardTitle>{t("byCategory")}</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col gap-3">
              {totals.byCategory.map((c) => {
                const share = totals.totalMinor > 0 ? Math.max(2, Math.round((c.totalMinor / totals.totalMinor) * 100)) : 0;
                return (
                  <li key={c.categoryId}>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <Link href={`/app/expenses?${withParam(sp, "category", c.categoryId)}`} className="inline-flex min-h-8 items-center gap-2 font-medium hover:underline">
                        {name(c)}
                        {c.kind === "stock" ? (
                          <Badge tone="gold" title={t("stockHint")}>
                            {t("stockBadge")}
                          </Badge>
                        ) : null}
                      </Link>
                      <span className="flex items-center gap-2">
                        <span className="num text-xs text-muted">{t("count", { count: c.count })}</span>
                        <Money minor={c.totalMinor} currency={currency} locale={locale} className="font-semibold" />
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 rounded-full bg-surface-2" aria-hidden>
                      <div className={cn("h-1.5 rounded-full", c.kind === "stock" ? "bg-secondary" : "bg-primary")} style={{ width: `${share}%` }} />
                    </div>
                  </li>
                );
              })}
            </ul>
            {totals.stockMinor > 0 ? <p className="mt-3 text-xs text-muted">{t("stockHint")}</p> : null}
          </CardContent>
        </Card>
      ) : null}

      {result.rows.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Receipt />}
            title={filtered ? t("noResults") : t("emptyTitle")}
            description={filtered ? t("noResultsHint") : t("emptyDescription")}
          />
        </Card>
      ) : (
        <>
          <ul className="flex flex-col gap-2 md:hidden">
            {result.rows.map((e) => (
              <li key={e.id}>
                <Card className="p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-1.5 text-sm font-medium">
                        {name({ nameAr: e.categoryNameAr, nameEn: e.categoryNameEn })}
                        <ExpenseBadges e={e} t={t} />
                      </p>
                      {e.description ? <p className="line-clamp-2 text-sm">{e.description}</p> : null}
                      <p className="text-xs text-muted">
                        {formatDate(e.spentOn, locale)}
                        {e.supplier ? ` · ${e.supplier}` : ""}
                        {e.paymentMethod ? ` · ${ts(`method.${e.paymentMethod}` as never)}` : ""}
                      </p>
                      <ExpenseLinks e={e} t={t} withReceipts={withReceipts} />
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <Money minor={e.amountMinor} currency={currency} locale={locale} className="font-semibold" />
                      {canWrite ? <ExpenseRowActions expense={toFormValues(e, currency)} {...shared} receiptsEnabled={withReceipts} /> : null}
                    </div>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
          <Card className="hidden overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead className="border-b border-border text-xs text-muted">
                <tr>
                  <th scope="col" className="px-4 py-3 text-start font-medium">{t("col.date")}</th>
                  <th scope="col" className="px-4 py-3 text-start font-medium">{t("col.category")}</th>
                  <th scope="col" className="px-4 py-3 text-start font-medium">{t("col.details")}</th>
                  <th scope="col" className="px-4 py-3 text-start font-medium">{t("col.method")}</th>
                  <th scope="col" className="px-4 py-3 text-end font-medium">{t("col.amount")}</th>
                  {canWrite ? (
                    <th scope="col" className="w-12 px-2 py-3">
                      <span className="sr-only">{t("actions")}</span>
                    </th>
                  ) : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {result.rows.map((e) => (
                  <tr key={e.id} className="align-top hover:bg-surface-2/60">
                    <td className="px-4 py-3 whitespace-nowrap">{formatDate(e.spentOn, locale)}</td>
                    <td className="px-4 py-3">
                      <div className="font-medium">{name({ nameAr: e.categoryNameAr, nameEn: e.categoryNameEn })}</div>
                      <div className="mt-1 flex flex-wrap gap-1">
                        <ExpenseBadges e={e} t={t} />
                      </div>
                    </td>
                    <td className="max-w-80 px-4 py-3">
                      {e.description ? <div className="line-clamp-2">{e.description}</div> : null}
                      {e.supplier ? <div className="text-xs text-muted">{e.supplier}</div> : null}
                      <ExpenseLinks e={e} t={t} withReceipts={withReceipts} />
                    </td>
                    <td className="px-4 py-3 text-muted">{e.paymentMethod ? ts(`method.${e.paymentMethod}` as never) : "—"}</td>
                    <td className="px-4 py-3 text-end">
                      <Money minor={e.amountMinor} currency={currency} locale={locale} className="font-semibold" />
                    </td>
                    {canWrite ? (
                      <td className="px-2 py-1.5">
                        <ExpenseRowActions expense={toFormValues(e, currency)} {...shared} receiptsEnabled={withReceipts} />
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <Pagination page={result.page} pages={result.pages} basePath="/app/expenses" params={sp} />
        </>
      )}
    </>
  );
}

function withParam(sp: SP, key: string, value: string): string {
  const next = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) if (typeof v === "string" && k !== "page" && k !== "new") next.set(k, v);
  next.set(key, value);
  return next.toString();
}

function toFormValues(e: ExpenseRow, currency: string) {
  return {
    id: e.id,
    amount: toDecimalString(e.amountMinor, currency),
    spentOn: e.spentOn,
    categoryId: e.categoryId,
    description: e.description ?? "",
    supplier: e.supplier ?? "",
    paymentMethod: e.paymentMethod ?? "",
    orderId: e.orderId,
    orderNumber: e.orderNumber,
    notes: e.notes ?? "",
    hasReceipt: e.hasReceipt,
  };
}

type TExpenses = Awaited<ReturnType<typeof getTranslations<"expenses">>>;

function ExpenseBadges({ e, t }: { e: ExpenseRow; t: TExpenses }) {
  return (
    <>
      {e.categoryKind === "stock" ? (
        <Badge tone="gold" title={t("stockHint")}>
          {t("stockBadge")}
        </Badge>
      ) : null}
      {e.recurringExpenseId ? (
        <Badge tone="info">
          <Repeat className="size-3" aria-hidden />
          {t("fromRecurring")}
        </Badge>
      ) : null}
    </>
  );
}

function ExpenseLinks({ e, t, withReceipts }: { e: ExpenseRow; t: TExpenses; withReceipts: boolean }) {
  if (!e.orderId && !(e.hasReceipt && withReceipts)) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3">
      {e.orderId && e.orderNumber ? (
        <Link href={`/app/orders/${e.orderId}`} className="num inline-flex min-h-11 items-center text-xs font-medium text-primary hover:underline md:min-h-8">
          {t("orderLink", { number: e.orderNumber })}
        </Link>
      ) : null}
      {e.hasReceipt && withReceipts ? (
        <a
          href={`/app/expenses/${e.id}/receipt`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center gap-1 text-xs font-medium text-primary hover:underline md:min-h-8"
        >
          <Paperclip className="size-3.5" aria-hidden />
          {t("viewReceipt")}
        </a>
      ) : null}
    </div>
  );
}

async function RecurringTab({ ctx, shared, canWrite }: { ctx: BusinessContext; shared: Shared; canWrite: boolean }) {
  const t = await getTranslations("expenses");
  const locale = await getLocale();
  const currency = ctx.business.currency;
  const entitled = hasFeature(ctx.entitlements, "recurring_expenses");
  const rows = await listRecurringExpenses(ctx);

  if (!entitled && rows.length === 0) {
    return <UpgradePrompt feature="recurring_expenses" canManageBilling={can(ctx, "billing.manage")} />;
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-xl text-sm text-muted">
          <p>{t("recurring.intro")}</p>
          <p>{t("recurring.autoNote")}</p>
        </div>
        {canWrite && entitled ? <AddRecurringButton {...shared} /> : null}
      </div>
      {!entitled ? <UpgradePrompt feature="recurring_expenses" canManageBilling={can(ctx, "billing.manage")} /> : null}
      {rows.length === 0 ? (
        <Card>
          <EmptyState icon={<Repeat />} title={t("recurring.emptyTitle")} description={t("recurring.emptyDescription")} />
        </Card>
      ) : (
        <ul className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
          {rows.map((r) => (
            <li key={r.id}>
              <Card className={cn("p-4", !r.isActive && "opacity-75")}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 font-semibold">
                      <span className="truncate">{r.description}</span>
                      <Badge tone={r.isActive ? "success" : "neutral"}>{r.isActive ? t("recurring.active") : t("recurring.paused")}</Badge>
                    </p>
                    <p className="flex flex-wrap items-center gap-1.5 text-sm text-muted">
                      {locale === "ar" ? r.categoryNameAr : r.categoryNameEn}
                      {r.categoryKind === "stock" ? <Badge tone="gold">{t("stockBadge")}</Badge> : null}
                      {r.supplier ? <span>· {r.supplier}</span> : null}
                    </p>
                  </div>
                  {canWrite ? (
                    <RecurringRowActions
                      item={{
                        id: r.id,
                        amount: toDecimalString(r.amountMinor, currency),
                        description: r.description,
                        categoryId: r.categoryId,
                        supplier: r.supplier ?? "",
                        paymentMethod: r.paymentMethod ?? "",
                        frequency: r.frequency,
                        nextRunOn: r.nextRunOn,
                        isActive: r.isActive,
                      }}
                      entitled={entitled}
                      {...shared}
                    />
                  ) : null}
                </div>
                <div className="mt-3 flex flex-wrap items-end justify-between gap-2">
                  <div className="text-sm">
                    <p className="font-medium">{t(`recurring.freq.${r.frequency}`)}</p>
                    <p className="text-muted">
                      {r.isActive ? t("recurring.nextOn", { date: formatDate(r.nextRunOn, locale, { style: "weekday" }) }) : null}
                    </p>
                    <p className="text-xs text-muted">
                      {r.lastRunOn ? t("recurring.lastRun", { date: formatDate(r.lastRunOn, locale) }) : t("recurring.neverRun")}
                    </p>
                  </div>
                  <Money minor={r.amountMinor} currency={currency} locale={locale} className="text-lg font-bold" />
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
