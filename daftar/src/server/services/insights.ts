import "server-only";
import { tenantTx, type BusinessContext } from "@/server/context";
import { addDaysIso } from "@/lib/finance/period";
import { buildInsights, zonedStart, type Insight, type InsightInput } from "@/lib/insights";
import { businessToday } from "./common";
import type { DashboardData } from "./metrics";

const DEFAULT_INACTIVE_DAYS = 60;

/**
 * Deterministic dashboard insights. Inputs come from figures the dashboard already computed plus a few
 * small aggregate queries; the rules themselves are pure (src/lib/insights.ts) and unit-tested.
 */
export async function getInsights(ctx: BusinessContext, data: DashboardData): Promise<Insight[]> {
  const { access, cards, charts, figures, lowStock } = data;
  if (!access.orders) return [];
  const input: InsightInput = {};
  const id = ctx.business.id;
  const tz = ctx.business.timezone;

  if (access.money && cards.netSales) {
    input.sales = { currentMinor: cards.netSales.current, previousMinor: cards.netSales.previous };
    input.oldOutstanding = figures.oldOutstanding;
  }
  if (access.money && charts && charts.topProducts[0]) {
    input.topProduct = {
      name: charts.topProducts[0].name,
      revenueMinor: charts.topProducts[0].revenueMinor,
      totalRevenueMinor: charts.itemSalesMinor,
      completedOrders: figures.completedOrders,
    };
  }
  if (charts && charts.channels[0] && charts.channels[0].channel !== "unset") {
    input.channelMix = {
      channel: charts.channels[0].channel,
      orders: charts.channels[0].orders,
      totalOrders: charts.channels.reduce((s, c) => s + c.orders, 0),
    };
  }
  if (access.inventory) {
    input.lowStock = { count: lowStock.length, names: lowStock.map((l) => l.name) };
  }

  await tenantTx(ctx, async (tx) => {
    if (access.costs) {
      const [p] = await tx<{ count: number }[]>`
        select count(*)::int as count from app.products
        where business_id = ${id} and deleted_at is null and is_active and cost_minor is null`;
      input.missingCosts = {
        estimatedOrders: figures.estimatedOrders,
        completedOrders: figures.completedOrders,
        productsWithoutCost: p?.count ?? 0,
      };
    }
    if (access.customers) {
      const [s] = await tx<{ inactiveDays: number | null }[]>`
        select (segment_rules ->> 'inactiveDays')::int as inactive_days from app.business_settings where business_id = ${id}`;
      const days = s?.inactiveDays && s.inactiveDays > 0 ? s.inactiveDays : DEFAULT_INACTIVE_DAYS;
      const cutoff = zonedStart(addDaysIso(businessToday(ctx), -days), tz);
      const [r] = await tx<{ count: number }[]>`
        select count(*)::int as count from (
          select o.customer_id
          from app.orders o
          join app.customers c on c.id = o.customer_id and c.deleted_at is null
          where o.business_id = ${id} and o.status = 'completed' and o.deleted_at is null and o.customer_id is not null
          group by o.customer_id
          having count(*) >= 2 and max(o.completed_at) < ${cutoff}
        ) x`;
      input.inactiveRepeat = { count: r?.count ?? 0, days };
    }
  });

  return buildInsights(input);
}
