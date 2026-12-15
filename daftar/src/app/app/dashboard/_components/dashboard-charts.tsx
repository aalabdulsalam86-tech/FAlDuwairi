import { getTranslations } from "next-intl/server";
import type { DashboardCharts as Charts } from "@/server/services/metrics";
import { sharePercent } from "@/lib/insights";
import { formatDate, formatNumber, formatPercent, money } from "@/lib/format";
import { ChartCard, RankedBarChart, SalesTrendChart } from "./charts";

/**
 * Builds the four dashboard charts on the server: labels, the screen-reader summary and the table view are
 * formatted here so the client components only draw.
 */
export async function DashboardCharts({
  charts,
  money: showMoney,
  costs,
  payments,
  currency,
  locale,
}: {
  charts: Charts;
  money: boolean;
  costs: boolean;
  payments: boolean;
  currency: string;
  locale: string;
}) {
  const t = await getTranslations("dashboard.charts");
  const tChannel = await getTranslations("statuses.channel");
  const tMethod = await getTranslations("statuses.method");
  const fmtMoney = (minor: number) => money(minor, currency, locale);
  const fmtInt = (n: number) => formatNumber(n, locale);
  const channelName = (c: string) => (c === "unset" ? t("channels.unset") : tChannel(c as never));
  const methodName = (m: string) => tMethod(m as never);
  const totalOrders = charts.channels.reduce((s, c) => s + c.orders, 0);
  const noOrders = totalOrders === 0;

  const bucketLabel = (date: string) =>
    charts.granularity === "week" ? t("weekOf", { date: formatDate(date, locale, { style: "short" }) }) : formatDate(date, locale, { style: "short" });

  // Sales trend
  const trend = charts.trend.map((p) => ({ label: bucketLabel(p.date), netSales: p.netSalesMinor, grossProfit: costs ? p.grossProfitMinor : null }));
  const totalSales = charts.trend.reduce((s, p) => s + p.netSalesMinor, 0);
  const best = charts.trend.reduce<(typeof charts.trend)[number] | null>((b, p) => (!b || p.netSalesMinor > b.netSalesMinor ? p : b), null);
  const trendSummary =
    noOrders || !best
      ? t("noData")
      : t("trend.summary", {
          total: fmtMoney(totalSales),
          granularity: charts.granularity,
          best: bucketLabel(best.date),
          bestValue: fmtMoney(best.netSalesMinor),
        });

  // Channels
  const topChannel = charts.channels[0];
  const channelSummary = topChannel
    ? t("channels.summary", { channel: channelName(topChannel.channel), count: fmtInt(topChannel.orders), total: fmtInt(totalOrders) })
    : t("noData");

  // Products
  const topProduct = charts.topProducts[0];
  const productSummary = topProduct
    ? t("products.summary", {
        name: topProduct.name,
        revenue: fmtMoney(topProduct.revenueMinor),
        share: formatPercent(sharePercent(topProduct.revenueMinor, charts.itemSalesMinor), locale),
      })
    : t("noData");

  // Payment methods
  const paidTotal = charts.paymentMethods.reduce((s, m) => s + m.amountMinor, 0);
  const topMethod = charts.paymentMethods[0];
  const methodSummary = topMethod
    ? t("methods.summary", {
        method: methodName(topMethod.method),
        amount: fmtMoney(topMethod.amountMinor),
        share: formatPercent(sharePercent(topMethod.amountMinor, paidTotal), locale),
      })
    : t("noPayments");

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {showMoney ? (
        <ChartCard
          className="lg:col-span-2"
          title={costs ? t("trend.title") : t("trend.titleSales")}
          description={charts.granularity === "week" ? t("trend.byWeek") : t("trend.byDay")}
          summary={trendSummary}
          empty={noOrders ? t("noData") : null}
          table={{
            columns: [
              { label: t("columns.period") },
              { label: t("columns.netSales"), numeric: true },
              ...(costs ? [{ label: t("columns.grossProfit"), numeric: true }] : []),
              { label: t("columns.orders"), numeric: true },
            ],
            rows: charts.trend.map((p) => [
              bucketLabel(p.date),
              fmtMoney(p.netSalesMinor),
              ...(costs ? [money(p.grossProfitMinor, currency, locale)] : []),
              fmtInt(p.orders),
            ]),
          }}
        >
          <SalesTrendChart
            data={trend}
            currency={currency}
            series={{ netSales: t("series.netSales"), grossProfit: costs ? t("series.grossProfit") : null }}
          />
        </ChartCard>
      ) : null}

      <ChartCard
        title={t("channels.title")}
        description={t("channels.description")}
        summary={channelSummary}
        empty={noOrders ? t("noData") : null}
        table={{
          columns: [
            { label: t("columns.channel") },
            { label: t("columns.orders"), numeric: true },
            { label: t("columns.share"), numeric: true },
            ...(showMoney ? [{ label: t("columns.netSales"), numeric: true }] : []),
          ],
          rows: charts.channels.map((c) => [
            channelName(c.channel),
            fmtInt(c.orders),
            formatPercent(sharePercent(c.orders, totalOrders), locale),
            ...(showMoney ? [fmtMoney(c.netSalesMinor)] : []),
          ]),
        }}
      >
        <RankedBarChart
          data={charts.channels.map((c) => ({ label: channelName(c.channel), value: c.orders }))}
          kind="count"
          currency={currency}
          seriesName={t("series.orders")}
        />
      </ChartCard>

      {showMoney ? (
        <ChartCard
          title={t("products.title")}
          description={t("products.description")}
          summary={productSummary}
          empty={charts.topProducts.length === 0 ? t("noData") : null}
          table={{
            columns: [
              { label: t("columns.product") },
              { label: t("columns.units"), numeric: true },
              { label: t("columns.revenue"), numeric: true },
              { label: t("columns.share"), numeric: true },
            ],
            rows: charts.topProducts.map((p) => [
              p.name,
              fmtInt(p.units),
              fmtMoney(p.revenueMinor),
              formatPercent(sharePercent(p.revenueMinor, charts.itemSalesMinor), locale),
            ]),
          }}
        >
          <RankedBarChart
            data={charts.topProducts.map((p) => ({ label: p.name, value: p.revenueMinor }))}
            kind="money"
            currency={currency}
            seriesName={t("series.revenue")}
          />
        </ChartCard>
      ) : null}

      {payments ? (
        <ChartCard
          title={t("methods.title")}
          description={t("methods.description")}
          summary={methodSummary}
          empty={charts.paymentMethods.length === 0 ? t("noPayments") : null}
          table={{
            columns: [
              { label: t("columns.method") },
              { label: t("columns.payments"), numeric: true },
              { label: t("columns.amount"), numeric: true },
              { label: t("columns.share"), numeric: true },
            ],
            rows: charts.paymentMethods.map((m) => [
              methodName(m.method),
              fmtInt(m.count),
              fmtMoney(m.amountMinor),
              formatPercent(sharePercent(m.amountMinor, paidTotal), locale),
            ]),
          }}
        >
          <RankedBarChart
            data={charts.paymentMethods.map((m) => ({ label: methodName(m.method), value: m.amountMinor }))}
            kind="money"
            currency={currency}
            seriesName={t("series.amount")}
          />
        </ChartCard>
      ) : null}
    </div>
  );
}
