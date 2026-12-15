import "server-only";
import type { Tx } from "@/server/db";
import { can, tenantTx, type BusinessContext } from "@/server/context";
import { hasFeature } from "@/lib/entitlements";
import { OPEN_ORDER_STATUSES, percentChange, type OrderStatus } from "@/lib/finance";
import { addDaysIso, type DateRange } from "@/lib/finance/period";
import { divRound } from "@/lib/money";
import {
  bucketKey,
  bucketsFor,
  INSIGHT_RULES,
  trendGranularity,
  zonedEndExclusive,
  zonedStart,
  type Granularity,
  type ResolvedPeriod,
} from "@/lib/insights";
import { businessToday } from "./common";
import { canSeeCosts, canSeeMoney } from "./orders";

/**
 * Dashboard figures. Every number is aggregated in SQL from the stored order, payment and expense records
 * (whose amounts were computed by src/lib/finance when they were written). Revenue and profit are recognised
 * on completed orders by completed_at in the business time zone; returned orders are excluded by status.
 */

export interface Compare {
  current: number;
  previous: number;
  /** % change vs previous; null when previous is 0 (shown as "—", never a fake 100%). */
  change: number | null;
}

function compare(current: number, previous: number): Compare {
  return { current, previous, change: percentChange(current, previous) };
}

export interface DashboardAccess {
  /** Net sales, order values, balances. */
  money: boolean;
  /** Cost of goods and gross profit (also needs the plan's "profit" feature). */
  costs: boolean;
  /** Operating profit (reports.financial + expenses.read + "profit" feature). */
  operatingProfit: boolean;
  orders: boolean;
  payments: boolean;
  customers: boolean;
  inventory: boolean;
}

export function dashboardAccess(ctx: BusinessContext): DashboardAccess {
  const profit = hasFeature(ctx.entitlements, "profit");
  const orders = can(ctx, "orders.read");
  return {
    money: orders && canSeeMoney(ctx),
    costs: orders && canSeeCosts(ctx) && profit,
    operatingProfit: orders && can(ctx, "reports.financial") && can(ctx, "expenses.read") && profit,
    orders,
    payments: can(ctx, "payments.read"),
    customers: can(ctx, "customers.read"),
    inventory: can(ctx, "inventory.read") && can(ctx, "products.read"),
  };
}

/** Preparation staff and drivers see their own work instead of business figures. */
export function isTaskFocused(ctx: BusinessContext): boolean {
  return !can(ctx, "orders.read") && (can(ctx, "orders.read_assigned") || can(ctx, "deliveries.read_assigned"));
}

export interface DashboardCards {
  netSales?: Compare;
  completedOrders?: Compare;
  averageOrder?: Compare;
  grossProfit?: Compare & { estimatedOrders: number };
  operatingProfit?: Compare & { estimatedOrders: number; operatingExpensesMinor: number };
  cashCollected?: Compare;
  outstanding?: { amountMinor: number; orders: number };
  newCustomers?: Compare;
}

export interface DashboardTasks {
  needs_confirmation: number;
  to_prepare: number;
  due_today: number;
  due_tomorrow: number;
  overdue: number;
  /** null when the user cannot see money. */
  unpaid: number | null;
  /** null when the user cannot see inventory. */
  lowStock: number | null;
}

export interface TrendPoint {
  /** Bucket start date (yyyy-MM-dd). */
  date: string;
  netSalesMinor: number;
  /** null when costs are hidden. */
  grossProfitMinor: number | null;
  orders: number;
}

export interface DashboardCharts {
  granularity: Granularity;
  trend: TrendPoint[];
  channels: { channel: string; orders: number; netSalesMinor: number }[];
  topProducts: { name: string; revenueMinor: number; units: number }[];
  /** Item sales of all products in the period (denominator for shares). */
  itemSalesMinor: number;
  paymentMethods: { method: string; amountMinor: number; count: number }[];
}

export interface LowStockItem {
  id: string;
  name: string;
  stock: number;
  threshold: number;
}

export interface DashboardData {
  access: DashboardAccess;
  hasOrders: boolean;
  cards: DashboardCards;
  tasks: DashboardTasks | null;
  charts: DashboardCharts | null;
  lowStock: LowStockItem[];
  /** Raw figures the insight rules need (see services/insights.ts). */
  figures: {
    completedOrders: number;
    estimatedOrders: number;
    oldOutstanding: { count: number; amountMinor: number };
  };
}

interface Bounds {
  curLo: Date;
  curHi: Date;
  prevLo: Date;
  prevHi: Date;
  lo: Date;
  hi: Date;
}

function boundsFor(period: ResolvedPeriod, tz: string): Bounds {
  const curLo = zonedStart(period.from, tz);
  const curHi = zonedEndExclusive(period.to, tz);
  const prevLo = zonedStart(period.previous.from, tz);
  const prevHi = zonedEndExclusive(period.previous.to, tz);
  return {
    curLo,
    curHi,
    prevLo,
    prevHi,
    lo: prevLo < curLo ? prevLo : curLo,
    hi: prevHi > curHi ? prevHi : curHi,
  };
}

/** Product name in the viewer's language (falls back to the order line's snapshot name). */
export function productNameSql(tx: Tx, locale: string) {
  return locale === "en" ? tx`coalesce(p.name_en, p.name_ar, i.name)` : tx`coalesce(p.name_ar, i.name)`;
}

const OPEN = OPEN_ORDER_STATUSES as readonly OrderStatus[] as string[];

export async function getDashboard(ctx: BusinessContext, period: ResolvedPeriod, locale: string): Promise<DashboardData> {
  const access = dashboardAccess(ctx);
  const id = ctx.business.id;
  const tz = ctx.business.timezone;
  const b = boundsFor(period, tz);
  const today = businessToday(ctx);
  const tomorrow = addDaysIso(today, 1);
  const oldBefore = addDaysIso(today, -INSIGHT_RULES.outstandingDays);

  return tenantTx(ctx, async (tx) => {
    const cards: DashboardCards = {};
    const figures: DashboardData["figures"] = { completedOrders: 0, estimatedOrders: 0, oldOutstanding: { count: 0, amountMinor: 0 } };
    let hasOrders = false;
    let tasks: DashboardTasks | null = null;
    let charts: DashboardCharts | null = null;
    let lowStock: LowStockItem[] = [];

    if (access.orders) {
      const [exists] = await tx<{ has: boolean }[]>`
        select exists (select 1 from app.orders where business_id = ${id} and deleted_at is null and status <> 'draft') as has`;
      hasOrders = Boolean(exists?.has);

      // Completed orders: current and previous period in one pass over the completed_at index.
      const [o] = await tx<
        {
          orders: number;
          netSales: number;
          grossProfit: number;
          estimated: number;
          prevOrders: number;
          prevNetSales: number;
          prevGrossProfit: number;
          directCosts: number;
          prevDirectCosts: number;
          prevEstimated: number;
        }[]
      >`
        select
          count(*) filter (where cur)::int as orders,
          coalesce(sum(net_sales_minor) filter (where cur), 0)::bigint as net_sales,
          coalesce(sum(gross_profit_minor) filter (where cur), 0)::bigint as gross_profit,
          coalesce(sum(direct_costs_minor) filter (where cur), 0)::bigint as direct_costs,
          count(*) filter (where cur and not cogs_complete)::int as estimated,
          count(*) filter (where prev)::int as prev_orders,
          coalesce(sum(net_sales_minor) filter (where prev), 0)::bigint as prev_net_sales,
          coalesce(sum(gross_profit_minor) filter (where prev), 0)::bigint as prev_gross_profit,
          coalesce(sum(direct_costs_minor) filter (where prev), 0)::bigint as prev_direct_costs,
          count(*) filter (where prev and not cogs_complete)::int as prev_estimated
        from (
          select o.net_sales_minor, o.gross_profit_minor, o.direct_costs_minor, o.cogs_complete,
                 (o.completed_at >= ${b.curLo} and o.completed_at < ${b.curHi}) as cur,
                 (o.completed_at >= ${b.prevLo} and o.completed_at < ${b.prevHi}) as prev
          from app.orders o
          where o.business_id = ${id} and o.status = 'completed' and o.deleted_at is null
            and o.completed_at >= ${b.lo} and o.completed_at < ${b.hi}
        ) x`;
      const ord = o ?? { orders: 0, netSales: 0, grossProfit: 0, estimated: 0, prevOrders: 0, prevNetSales: 0, prevGrossProfit: 0, directCosts: 0, prevDirectCosts: 0, prevEstimated: 0 };
      figures.completedOrders = ord.orders;
      figures.estimatedOrders = ord.estimated;
      cards.completedOrders = compare(ord.orders, ord.prevOrders);
      if (access.money) {
        cards.netSales = compare(ord.netSales, ord.prevNetSales);
        cards.averageOrder = compare(
          ord.orders > 0 ? divRound(ord.netSales, ord.orders) : 0,
          ord.prevOrders > 0 ? divRound(ord.prevNetSales, ord.prevOrders) : 0,
        );
      }
      if (access.costs) {
        cards.grossProfit = { ...compare(ord.grossProfit, ord.prevGrossProfit), estimatedOrders: ord.estimated };
      }
      if (access.operatingProfit) {
        const [e] = await tx<{ cur: number; prev: number }[]>`
          select coalesce(sum(e.amount_minor) filter (where e.spent_on between ${period.from} and ${period.to}), 0)::bigint as cur,
                 coalesce(sum(e.amount_minor) filter (where e.spent_on between ${period.previous.from} and ${period.previous.to}), 0)::bigint as prev
          from app.expenses e
          join app.expense_categories c on c.id = e.category_id and c.business_id = e.business_id
          where e.business_id = ${id} and e.deleted_at is null and c.kind = 'operating'
            and e.spent_on between ${period.previous.from < period.from ? period.previous.from : period.from}
                             and ${period.previous.to > period.to ? period.previous.to : period.to}`;
        const opex = e ?? { cur: 0, prev: 0 };
        // Operating profit = Σ gross profit − Σ order direct costs − operating expenses (stock purchases excluded).
        cards.operatingProfit = {
          ...compare(ord.grossProfit - ord.directCosts - opex.cur, ord.prevGrossProfit - ord.prevDirectCosts - opex.prev),
          estimatedOrders: ord.estimated,
          operatingExpensesMinor: opex.cur,
        };
      }

      if (access.money) {
        const [out] = await tx<{ amount: number; count: number; oldAmount: number; oldCount: number }[]>`
          select coalesce(sum(outstanding_minor), 0)::bigint as amount, count(*)::int as count,
                 coalesce(sum(outstanding_minor) filter (where basis < ${oldBefore}::date), 0)::bigint as old_amount,
                 count(*) filter (where basis < ${oldBefore}::date)::int as old_count
          from (
            select o.outstanding_minor,
                   coalesce((o.completed_at at time zone ${tz})::date, o.delivery_date, o.order_date) as basis
            from app.orders o
            where o.business_id = ${id} and o.deleted_at is null and o.outstanding_minor > 0
              and o.status not in ('draft', 'cancelled', 'returned')
          ) x`;
        cards.outstanding = { amountMinor: out?.amount ?? 0, orders: out?.count ?? 0 };
        figures.oldOutstanding = { count: out?.oldCount ?? 0, amountMinor: out?.oldAmount ?? 0 };
      }

      // Today's tasks: the same conditions as the orders list attention filters (services/orders.ts).
      const [tk] = await tx<{ needsConfirmation: number; toPrepare: number; dueToday: number; dueTomorrow: number; overdue: number; unpaid: number }[]>`
        select
          count(*) filter (where status = 'pending')::int as needs_confirmation,
          count(*) filter (where status in ('confirmed', 'preparing') and coalesce(prep_date, delivery_date, order_date) <= ${tomorrow}::date)::int as to_prepare,
          count(*) filter (where delivery_date = ${today}::date and status = any(${OPEN}))::int as due_today,
          count(*) filter (where delivery_date = ${tomorrow}::date and status = any(${OPEN}))::int as due_tomorrow,
          count(*) filter (where delivery_date < ${today}::date and status = any(${OPEN}))::int as overdue,
          count(*) filter (where outstanding_minor > 0 and status not in ('draft', 'cancelled', 'returned'))::int as unpaid
        from app.orders
        where business_id = ${id} and deleted_at is null and (status = any(${OPEN}) or outstanding_minor > 0)`;
      tasks = {
        needs_confirmation: tk?.needsConfirmation ?? 0,
        to_prepare: tk?.toPrepare ?? 0,
        due_today: tk?.dueToday ?? 0,
        due_tomorrow: tk?.dueTomorrow ?? 0,
        overdue: tk?.overdue ?? 0,
        unpaid: access.money ? (tk?.unpaid ?? 0) : null,
        lowStock: null,
      };

      charts = await loadCharts(tx, ctx, period, b, access, locale);
    }

    if (access.payments) {
      const [p] = await tx<{ cur: number; prev: number }[]>`
        select
          coalesce(sum(case when kind = 'payment' then amount_minor else -amount_minor end)
                   filter (where paid_at >= ${b.curLo} and paid_at < ${b.curHi}), 0)::bigint as cur,
          coalesce(sum(case when kind = 'payment' then amount_minor else -amount_minor end)
                   filter (where paid_at >= ${b.prevLo} and paid_at < ${b.prevHi}), 0)::bigint as prev
        from app.payments
        where business_id = ${id} and status = 'succeeded' and paid_at >= ${b.lo} and paid_at < ${b.hi}`;
      cards.cashCollected = compare(p?.cur ?? 0, p?.prev ?? 0);
    }

    if (access.customers) {
      const [c] = await tx<{ cur: number; prev: number }[]>`
        select count(*) filter (where created_at >= ${b.curLo} and created_at < ${b.curHi})::int as cur,
               count(*) filter (where created_at >= ${b.prevLo} and created_at < ${b.prevHi})::int as prev
        from app.customers
        where business_id = ${id} and deleted_at is null and merged_into_id is null
          and created_at >= ${b.lo} and created_at < ${b.hi}`;
      cards.newCustomers = compare(c?.cur ?? 0, c?.prev ?? 0);
    }

    if (access.inventory) {
      lowStock = await loadLowStock(tx, id, locale);
      if (tasks) tasks.lowStock = lowStock.length;
    }

    return { access, hasOrders, cards, tasks, charts, lowStock, figures };
  });
}

/** Products at or below their low-stock threshold (only when inventory tracking is on for the business). */
export async function loadLowStock(tx: Tx, businessId: string, locale: string, limit = 50): Promise<LowStockItem[]> {
  return tx<LowStockItem[]>`
    select p.id, ${locale === "en" ? tx`coalesce(p.name_en, p.name_ar)` : tx`p.name_ar`} as name,
           coalesce(v.stock, p.stock_quantity)::int as stock, p.low_stock_threshold as threshold
    from app.products p
    join app.business_settings s on s.business_id = p.business_id and s.inventory_enabled
    left join lateral (
      select sum(pv.stock_quantity) as stock from app.product_variants pv where pv.product_id = p.id and pv.is_active
    ) v on true
    where p.business_id = ${businessId} and p.deleted_at is null and p.is_active and p.track_inventory
      and p.low_stock_threshold is not null and coalesce(v.stock, p.stock_quantity) <= p.low_stock_threshold
    order by coalesce(v.stock, p.stock_quantity) - p.low_stock_threshold, name
    limit ${limit}`;
}

async function loadCharts(
  tx: Tx,
  ctx: BusinessContext,
  period: ResolvedPeriod,
  b: Bounds,
  access: DashboardAccess,
  locale: string,
): Promise<DashboardCharts> {
  const id = ctx.business.id;
  const tz = ctx.business.timezone;
  const range: DateRange = { from: period.from, to: period.to };
  const granularity = trendGranularity(range);

  const daily = await tx<{ day: string; netSales: number; grossProfit: number; orders: number }[]>`
    select (completed_at at time zone ${tz})::date as day, sum(net_sales_minor)::bigint as net_sales,
           sum(gross_profit_minor)::bigint as gross_profit, count(*)::int as orders
    from app.orders
    where business_id = ${id} and status = 'completed' and deleted_at is null
      and completed_at >= ${b.curLo} and completed_at < ${b.curHi}
    group by 1`;
  const byBucket = new Map<string, TrendPoint>();
  for (const k of bucketsFor(range, granularity)) {
    // A first week that starts before the period is labelled from the period's first day.
    byBucket.set(k, { date: k < period.from ? period.from : k, netSalesMinor: 0, grossProfitMinor: access.costs ? 0 : null, orders: 0 });
  }
  for (const d of daily) {
    const point = byBucket.get(bucketKey(d.day, granularity));
    if (!point) continue;
    point.netSalesMinor += d.netSales;
    point.orders += d.orders;
    if (point.grossProfitMinor !== null) point.grossProfitMinor += d.grossProfit;
  }
  const trend = [...byBucket.values()].map((p) => (access.money ? p : { ...p, netSalesMinor: 0, grossProfitMinor: null }));

  const channels = await tx<{ channel: string; orders: number; netSalesMinor: number }[]>`
    select coalesce(channel, 'unset') as channel, count(*)::int as orders, sum(net_sales_minor)::bigint as net_sales_minor
    from app.orders
    where business_id = ${id} and status = 'completed' and deleted_at is null
      and completed_at >= ${b.curLo} and completed_at < ${b.curHi}
    group by 1 order by orders desc, net_sales_minor desc`;

  let topProducts: DashboardCharts["topProducts"] = [];
  let itemSalesMinor = 0;
  if (access.money) {
    const rows = await tx<{ name: string; revenueMinor: number; units: number; total: number }[]>`
      select ${productNameSql(tx, locale)} as name, sum(i.line_subtotal_minor)::bigint as revenue_minor,
             sum(i.quantity)::int as units, (sum(sum(i.line_subtotal_minor)) over ())::bigint as total
      from app.orders o
      join app.order_items i on i.order_id = o.id
      left join app.products p on p.id = i.product_id
      where o.business_id = ${id} and o.status = 'completed' and o.deleted_at is null
        and o.completed_at >= ${b.curLo} and o.completed_at < ${b.curHi}
      group by 1, coalesce(i.product_id::text, 'item:' || i.name)
      order by revenue_minor desc, name
      limit 5`;
    topProducts = rows.map(({ name, revenueMinor, units }) => ({ name, revenueMinor, units }));
    itemSalesMinor = rows[0]?.total ?? 0;
  }

  let paymentMethods: DashboardCharts["paymentMethods"] = [];
  if (access.payments) {
    paymentMethods = await tx<DashboardCharts["paymentMethods"]>`
      select method, sum(amount_minor)::bigint as amount_minor, count(*)::int as count
      from app.payments
      where business_id = ${id} and status = 'succeeded' and kind = 'payment'
        and paid_at >= ${b.curLo} and paid_at < ${b.curHi}
      group by method order by amount_minor desc`;
  }

  return {
    granularity,
    trend,
    channels: access.money ? channels : channels.map((c) => ({ ...c, netSalesMinor: 0 })),
    topProducts,
    itemSalesMinor,
    paymentMethods,
  };
}

// ---------------------------------------------------------------------------
// Task-focused dashboard (preparation staff, drivers)
// ---------------------------------------------------------------------------

export interface AssignedOrder {
  id: string;
  orderNumber: string;
  customerName: string | null;
  status: OrderStatus;
  workDate: string;
  deliverySlot: string | null;
  fulfillment: "delivery" | "pickup" | "none";
  area: string | null;
  itemsSummary: string | null;
  isDriver: boolean;
  /** Amount to collect on delivery (drivers only). */
  collectMinor: number | null;
}

export interface AssignedWork {
  today: string;
  tomorrow: string;
  overdue: AssignedOrder[];
  dueToday: AssignedOrder[];
  dueTomorrow: AssignedOrder[];
}

/**
 * Open orders assigned to the current user (to prepare, or to deliver) due by tomorrow.
 * Preparation date = prep date, else delivery date, else order date; drivers go by the delivery date.
 */
export async function getAssignedWork(ctx: BusinessContext): Promise<AssignedWork> {
  const today = businessToday(ctx);
  const tomorrow = addDaysIso(today, 1);
  const prep = can(ctx, "orders.read_assigned");
  const driver = can(ctx, "deliveries.read_assigned");
  const collect = can(ctx, "deliveries.update");
  const rows = await tenantTx(ctx, (tx) =>
    tx<(Omit<AssignedOrder, "collectMinor"> & { outstandingMinor: number })[]>`
      select * from (
        select o.id, o.order_number, o.customer_name, o.status, o.delivery_slot, o.fulfillment, o.outstanding_minor,
               o.delivery_address ->> 'area' as area,
               (o.driver_id = ${ctx.userId} and ${driver}) as is_driver,
               case when o.driver_id = ${ctx.userId} and ${driver} then o.delivery_date
                    else coalesce(o.prep_date, o.delivery_date, o.order_date) end as work_date,
               (select string_agg(i.quantity || '× ' || i.name, '، ' order by i.sort) from app.order_items i where i.order_id = o.id) as items_summary
        from app.orders o
        where o.business_id = ${ctx.business.id} and o.deleted_at is null and o.status = any(${OPEN})
          and ((${prep} and o.assigned_to = ${ctx.userId}) or (${driver} and o.driver_id = ${ctx.userId}))
      ) x
      where work_date is not null and work_date <= ${tomorrow}::date
      order by work_date, delivery_slot nulls last, order_number
      limit 200`,
  );
  const list = rows.map(({ outstandingMinor, ...r }) => ({
    ...r,
    collectMinor: r.isDriver && collect && outstandingMinor > 0 ? outstandingMinor : null,
  }));
  return {
    today,
    tomorrow,
    overdue: list.filter((r) => r.workDate < today),
    dueToday: list.filter((r) => r.workDate === today),
    dueTomorrow: list.filter((r) => r.workDate === tomorrow),
  };
}
