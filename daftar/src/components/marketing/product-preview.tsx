"use client";

import { useId, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, ClipboardList, RotateCcw, TrendingUp, Wallet } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatMoney, sumMinor } from "@/lib/money";
import { formatPercent } from "@/lib/format";
import {
  calculateOperatingProfit,
  calculateOrderProfit,
  marginPercent,
  summarizePayments,
  type OrderStatus,
  type PaymentRecord,
} from "@/lib/finance";
import { Badge } from "@/components/ui/badge";
import { Logo } from "@/components/shell/logo";
import { OrderStatusBadge, PaymentStatusBadge } from "@/components/app/status-badge";

export interface PreviewStrings {
  label: string;
  ariaLabel: string;
  business: string;
  tabs: { orders: string; payments: string; profit: string };
  orders: { filterLabel: string; all: string; today: string; unpaid: string; empty: string; whenToday: string; whenTomorrow: string };
  customers: readonly string[];
  products: readonly string[];
  payments: { collected: string; outstanding: string; owesTitle: string; record: string; recordAria: string; allPaid: string; reset: string };
  profit: {
    period: string;
    sales: string;
    productCosts: string;
    grossProfit: string;
    directCosts: string;
    expenses: string;
    operatingProfit: string;
    margin: string;
    estimated: string;
    estimatedNote: string;
    addCost: string;
    exactNote: string;
    undo: string;
  };
}

/** Clearly fictional example data (amounts in fils, 1 KD = 1000). */
const SAMPLE_ORDERS: readonly {
  number: string;
  totalMinor: number;
  depositMinor: number;
  status: OrderStatus;
  when: "today" | "tomorrow";
  slot: string;
}[] = [
  { number: "DF-1041", totalMinor: 12000, depositMinor: 12000, status: "preparing", when: "today", slot: "18:00–21:00" },
  { number: "DF-1042", totalMinor: 17000, depositMinor: 5000, status: "confirmed", when: "today", slot: "15:00–18:00" },
  { number: "DF-1043", totalMinor: 25000, depositMinor: 0, status: "ready", when: "tomorrow", slot: "12:00–15:00" },
  { number: "DF-1044", totalMinor: 13500, depositMinor: 13500, status: "out_for_delivery", when: "today", slot: "12:00–15:00" },
  { number: "DF-1045", totalMinor: 15000, depositMinor: 0, status: "confirmed", when: "tomorrow", slot: "18:00–21:00" },
];

/** One example month. The missing cost is what makes the figure "estimated" until it is added. */
const SAMPLE_MONTH = {
  salesMinor: 1_245_500,
  knownCogsMinor: 468_200,
  missingCogsMinor: 54_000,
  directCostsMinor: 86_750,
  operatingExpensesMinor: 120_000,
};

type Tab = "orders" | "payments" | "profit";
type Filter = "all" | "today" | "unpaid";
const TABS: readonly Tab[] = ["orders", "payments", "profit"];
const TAB_ICONS = { orders: ClipboardList, payments: Wallet, profit: TrendingUp } as const;

/** Interactive phone mock of the app for the landing page hero. Everything here is local, fictional state. */
export function ProductPreview({ strings: s, locale }: { strings: PreviewStrings; locale: "ar" | "en" }) {
  const baseId = useId();
  const [tab, setTab] = useState<Tab>("orders");
  const [filter, setFilter] = useState<Filter>("all");
  const [settled, setSettled] = useState<ReadonlySet<string>>(new Set());
  const [costAdded, setCostAdded] = useState(false);
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({ orders: null, payments: null, profit: null });

  const money = (minor: number) => formatMoney(minor, "KWD", { locale });

  const orders = SAMPLE_ORDERS.map((o, i) => {
    const payments: PaymentRecord[] = [];
    if (o.depositMinor > 0) payments.push({ kind: "payment", amountMinor: o.depositMinor, status: "succeeded" });
    if (settled.has(o.number) && o.totalMinor > o.depositMinor) {
      payments.push({ kind: "payment", amountMinor: o.totalMinor - o.depositMinor, status: "succeeded" });
    }
    const summary = summarizePayments({ totalMinor: o.totalMinor, status: o.status, payments });
    return { ...o, customer: s.customers[i] ?? "", product: s.products[i] ?? "", ...summary };
  });
  const visible = orders.filter((o) => (filter === "today" ? o.when === "today" : filter === "unpaid" ? o.outstandingMinor > 0 : true));
  const owing = orders.filter((o) => o.outstandingMinor > 0);
  const collectedMinor = sumMinor(orders.map((o) => o.netCollectedMinor));
  const outstandingMinor = sumMinor(owing.map((o) => o.outstandingMinor));

  const month = calculateOrderProfit({
    totalMinor: SAMPLE_MONTH.salesMinor,
    taxMinor: 0,
    allowanceMinor: 0,
    cogsMinor: SAMPLE_MONTH.knownCogsMinor + (costAdded ? SAMPLE_MONTH.missingCogsMinor : 0),
    cogsComplete: costAdded,
    directCostsMinor: SAMPLE_MONTH.directCostsMinor,
  });
  const operatingProfit = calculateOperatingProfit({
    grossProfitMinor: month.grossProfitMinor,
    orderDirectCostsMinor: SAMPLE_MONTH.directCostsMinor,
    operatingExpensesMinor: SAMPLE_MONTH.operatingExpensesMinor,
  });
  const margin = marginPercent(month.grossProfitMinor, month.netSalesMinor);

  const onTabKey = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    const index = TABS.indexOf(tab);
    const rtl = getComputedStyle(e.currentTarget).direction === "rtl";
    let next: number | null = null;
    if (e.key === "ArrowRight") next = rtl ? index - 1 : index + 1;
    else if (e.key === "ArrowLeft") next = rtl ? index + 1 : index - 1;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = TABS.length - 1;
    if (next === null) return;
    e.preventDefault();
    const target = TABS[(next + TABS.length) % TABS.length]!;
    setTab(target);
    tabRefs.current[target]?.focus();
  };

  const filters: { key: Filter; label: string }[] = [
    { key: "all", label: s.orders.all },
    { key: "today", label: s.orders.today },
    { key: "unpaid", label: s.orders.unpaid },
  ];

  return (
    <div role="group" aria-label={`${s.ariaLabel} (${s.label})`} className="relative mx-auto w-full max-w-[340px]">
      <div
        aria-hidden
        className="absolute -inset-6 -z-10 rounded-[3rem] bg-[radial-gradient(closest-side,var(--primary-soft),transparent)] opacity-90"
      />
      <div aria-hidden className="absolute -end-4 top-16 -z-10 size-24 rounded-full bg-secondary-soft blur-xl" />
      <div className="rounded-[2.4rem] border border-border-strong bg-surface p-2 shadow-[0_30px_60px_-24px_rgb(var(--shadow-color)/0.35)]">
        <div className="overflow-hidden rounded-[2rem] border border-border bg-background">
          <div aria-hidden className="flex justify-center pt-2.5">
            <span className="h-1.5 w-16 rounded-full bg-border-strong" />
          </div>
          <div className="flex items-center gap-2.5 px-4 pb-3 pt-3">
            <Logo className="size-8" />
            <p className="min-w-0 flex-1 truncate text-sm font-semibold">{s.business}</p>
            <Badge tone="gold" className="text-[11px]">
              {s.label}
            </Badge>
          </div>

          <div role="tablist" aria-label={s.ariaLabel} className="mx-3 grid grid-cols-3 gap-1 rounded-lg bg-surface-2 p-1">
            {TABS.map((key) => {
              const Icon = TAB_ICONS[key];
              const selected = tab === key;
              return (
                <button
                  key={key}
                  ref={(el) => {
                    tabRefs.current[key] = el;
                  }}
                  type="button"
                  role="tab"
                  id={`${baseId}-tab-${key}`}
                  aria-selected={selected}
                  aria-controls={`${baseId}-panel-${key}`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setTab(key)}
                  onKeyDown={onTabKey}
                  className={cn(
                    "flex min-h-11 items-center justify-center gap-1.5 rounded-md text-[13px] font-medium text-muted transition-colors [&_svg]:size-4",
                    selected && "bg-surface text-foreground shadow-sm",
                  )}
                >
                  <Icon aria-hidden />
                  {s.tabs[key]}
                </button>
              );
            })}
          </div>

          <div
            role="tabpanel"
            id={`${baseId}-panel-${tab}`}
            aria-labelledby={`${baseId}-tab-${tab}`}
            tabIndex={0}
            className="h-[452px] overflow-y-auto px-3 pb-4 pt-3 scrollbar-none focus-visible:outline-offset-[-2px]"
          >
            {tab === "orders" ? (
              <div>
                <div role="group" aria-label={s.orders.filterLabel} className="flex gap-1.5">
                  {filters.map((f) => (
                    <button
                      key={f.key}
                      type="button"
                      aria-pressed={filter === f.key}
                      onClick={() => setFilter(f.key)}
                      className={cn(
                        "relative h-8 rounded-full border border-border bg-surface px-3 text-xs font-medium text-muted after:absolute after:-inset-y-1.5 after:inset-x-0 after:content-['']",
                        filter === f.key && "border-primary bg-primary text-primary-foreground",
                      )}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
                {visible.length === 0 ? (
                  <p className="mt-10 text-center text-sm text-muted">{s.orders.empty}</p>
                ) : (
                  <ul className="mt-3 space-y-2">
                    {visible.map((o) => (
                      <li key={o.number} className="flex gap-2.5 rounded-lg border border-border bg-surface p-2.5">
                        <span
                          aria-hidden
                          className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary-soft text-sm font-semibold text-primary-soft-foreground"
                        >
                          {o.customer.slice(0, 1)}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <p className="truncate text-sm font-semibold">{o.customer}</p>
                            <span className="num text-sm font-semibold">{money(o.totalMinor)}</span>
                          </div>
                          <p className="truncate text-xs text-muted">{o.product}</p>
                          <div className="mt-1.5 flex flex-wrap items-center gap-1">
                            <OrderStatusBadge status={o.status} className="px-2 text-[11px]" />
                            <PaymentStatusBadge status={o.paymentStatus} className="px-2 text-[11px]" />
                            <span className="text-[11px] text-muted">
                              {o.when === "today" ? s.orders.whenToday : s.orders.whenTomorrow} · <span className="num">{o.slot}</span>
                            </span>
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : null}

            {tab === "payments" ? (
              <div>
                <dl className="grid grid-cols-2 gap-2">
                  <div className="rounded-lg border border-border bg-surface p-3">
                    <dt className="text-xs text-muted">{s.payments.collected}</dt>
                    <dd className="num mt-1 text-base font-bold">{money(collectedMinor)}</dd>
                  </div>
                  <div className="rounded-lg border border-border bg-surface p-3">
                    <dt className="text-xs text-muted">{s.payments.outstanding}</dt>
                    <dd className="num mt-1 text-base font-bold">{money(outstandingMinor)}</dd>
                  </div>
                </dl>
                <h3 className="mt-4 text-sm font-semibold">{s.payments.owesTitle}</h3>
                {owing.length === 0 ? (
                  <div role="status" className="mt-3 flex flex-col items-center gap-3 rounded-lg border border-border bg-surface p-5 text-center">
                    <CheckCircle2 aria-hidden className="size-8 text-success" />
                    <p className="text-sm">{s.payments.allPaid}</p>
                    <button
                      type="button"
                      onClick={() => setSettled(new Set())}
                      className="inline-flex h-11 items-center gap-1.5 rounded-md px-3 text-sm font-medium text-primary hover:bg-surface-2"
                    >
                      <RotateCcw aria-hidden className="size-4" />
                      {s.payments.reset}
                    </button>
                  </div>
                ) : (
                  <ul className="mt-2 space-y-2">
                    {owing.map((o) => (
                      <li key={o.number} className="flex items-center gap-2 rounded-lg border border-border bg-surface p-2.5">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold">{o.customer}</p>
                          <p className="text-xs text-muted">
                            <span className="num">{o.number}</span>
                          </p>
                        </div>
                        <span className="num text-sm font-semibold text-danger-text">{money(o.outstandingMinor)}</span>
                        <button
                          type="button"
                          aria-label={s.payments.recordAria.replace("{name}", o.customer)}
                          onClick={() => setSettled((prev) => new Set(prev).add(o.number))}
                          className="inline-flex h-11 shrink-0 items-center rounded-md bg-primary-soft px-2.5 text-xs font-semibold text-primary-soft-foreground hover:bg-primary-soft/80"
                        >
                          {s.payments.record}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : null}

            {tab === "profit" ? (
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">{s.profit.period}</h3>
                  {month.estimated ? <Badge tone="warning">{s.profit.estimated}</Badge> : null}
                </div>
                <dl className="mt-2 divide-y divide-border rounded-lg border border-border bg-surface text-sm">
                  <ProfitRow label={s.profit.sales} value={money(month.netSalesMinor)} />
                  <ProfitRow label={s.profit.productCosts} value={money(-(SAMPLE_MONTH.knownCogsMinor + (costAdded ? SAMPLE_MONTH.missingCogsMinor : 0)))} muted />
                  <ProfitRow label={s.profit.grossProfit} value={money(month.grossProfitMinor)} strong />
                  <ProfitRow label={s.profit.directCosts} value={money(-SAMPLE_MONTH.directCostsMinor)} muted />
                  <ProfitRow label={s.profit.expenses} value={money(-SAMPLE_MONTH.operatingExpensesMinor)} muted />
                  <ProfitRow label={s.profit.operatingProfit} value={money(operatingProfit)} strong highlight />
                </dl>
                <p className="mt-2 text-xs text-muted">{s.profit.margin.replace("{value}", formatPercent(margin, locale))}</p>
                <div
                  role="status"
                  className={cn(
                    "mt-3 flex items-start gap-2 rounded-lg p-3 text-xs",
                    month.estimated ? "bg-warning-soft text-warning-text" : "bg-success-soft text-success",
                  )}
                >
                  {month.estimated ? <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" /> : <CheckCircle2 aria-hidden className="mt-0.5 size-4 shrink-0" />}
                  <p className="flex-1">{month.estimated ? s.profit.estimatedNote : s.profit.exactNote}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setCostAdded((v) => !v)}
                  className="mt-2 inline-flex h-11 w-full items-center justify-center rounded-md border border-border-strong bg-surface text-sm font-medium hover:bg-surface-2"
                >
                  {costAdded ? s.profit.undo : s.profit.addCost}
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

function ProfitRow({ label, value, strong, muted, highlight }: { label: string; value: string; strong?: boolean; muted?: boolean; highlight?: boolean }) {
  return (
    <div className={cn("flex items-center justify-between gap-3 px-3 py-2", highlight && "bg-primary-soft/60")}>
      <dt className={cn("min-w-0", muted ? "text-muted" : "text-foreground", strong && "font-semibold")}>{label}</dt>
      <dd className={cn("num whitespace-nowrap", strong ? "font-bold" : "text-muted", highlight && "text-primary-soft-foreground")}>{value}</dd>
    </div>
  );
}
