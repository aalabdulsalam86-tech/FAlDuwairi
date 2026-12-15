"use client";

import { useId, useState, useSyncExternalStore } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Bar, BarChart, CartesianGrid, LabelList, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Table2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { divRound, minorFactor } from "@/lib/money";
import { money } from "@/lib/format";
import { cn } from "@/lib/utils";

/*
 * Chart colours: the validated reference categorical slots 1–2 (blue, orange), stepped separately for the
 * dark surface. Text never uses series colours; values and labels use the text tokens.
 */
const VIZ_VARS =
  "[--viz-1:#257de0] [--viz-2:#f47230] dark:[--viz-1:#338ced] dark:[--viz-2:#e76624] [--viz-grid:var(--border)] [--viz-ink:var(--muted)]";

function subscribeReducedMotion(callback: () => void) {
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  mq.addEventListener("change", callback);
  return () => mq.removeEventListener("change", callback);
}

function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReducedMotion,
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => true,
  );
}

/** Axis ticks: whole currency units, compact (1.2K). Display only. */
function compactMoney(minor: number, currency: string, locale: string): string {
  const major = divRound(minor, minorFactor(currency));
  return new Intl.NumberFormat(locale === "ar" ? "ar-KW-u-nu-latn" : "en", { notation: "compact", maximumFractionDigits: 1 }).format(major);
}

export interface TableView {
  columns: { label: string; numeric?: boolean }[];
  rows: string[][];
}

/** Card with a title, an always-available screen-reader summary and a data-table toggle. */
export function ChartCard({
  title,
  description,
  summary,
  table,
  empty,
  className,
  children,
}: {
  title: string;
  description?: string;
  summary: string;
  table: TableView;
  empty?: string | null;
  className?: string;
  children: React.ReactNode;
}) {
  const t = useTranslations("dashboard.charts");
  const [showTable, setShowTable] = useState(false);
  const titleId = useId();
  const descId = useId();
  const tableId = useId();
  return (
    <Card className={cn("flex flex-col", className)}>
      <CardHeader>
        <div className="min-w-0">
          <CardTitle id={titleId}>{title}</CardTitle>
          {description ? <CardDescription>{description}</CardDescription> : null}
        </div>
        {!empty ? (
          <Button
            variant="ghost"
            size="sm"
            className="min-h-11 shrink-0"
            aria-expanded={showTable}
            aria-controls={tableId}
            onClick={() => setShowTable((v) => !v)}
          >
            <Table2 aria-hidden />
            {showTable ? t("hideTable") : t("showTable")}
          </Button>
        ) : null}
      </CardHeader>
      <CardContent className="flex-1">
        <figure aria-labelledby={titleId} aria-describedby={descId} className="m-0">
          <p id={descId} className="sr-only">
            {summary}
          </p>
          {empty ? <p className="py-10 text-center text-sm text-muted">{empty}</p> : <div aria-hidden>{children}</div>}
        </figure>
        {!empty && showTable ? (
          <div id={tableId} className="mt-3 max-h-80 overflow-auto rounded-md border border-border">
            <table className="w-full text-sm">
              <caption className="sr-only">{title}</caption>
              <thead className="sticky top-0 bg-surface-2 text-xs text-muted">
                <tr>
                  {table.columns.map((c) => (
                    <th key={c.label} scope="col" className={cn("px-3 py-2 font-medium", c.numeric ? "text-end" : "text-start")}>
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {table.rows.map((r, i) => (
                  <tr key={i}>
                    {r.map((cell, j) => (
                      <td key={j} className={cn("px-3 py-1.5", table.columns[j]?.numeric ? "num text-end" : "text-start")}>
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

interface TooltipRow {
  name: string;
  value: string;
  color: string;
}

function TooltipBox({ label, rows }: { label?: string; rows: TooltipRow[] }) {
  return (
    <div className="rounded-md border border-border bg-surface px-3 py-2 text-sm shadow-[var(--shadow-raised)]">
      {label ? <p className="mb-1 text-xs text-muted">{label}</p> : null}
      <ul className="flex flex-col gap-0.5">
        {rows.map((r) => (
          <li key={r.name} className="flex items-center gap-2">
            <span aria-hidden className="h-0.5 w-3 rounded-full" style={{ background: r.color }} />
            <span className="num font-semibold">{r.value}</span>
            <span className="text-xs text-muted">{r.name}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export interface TrendDatum {
  label: string;
  netSales: number;
  grossProfit: number | null;
}

/** Net sales and gross profit over time: two lines on one money axis, time running with the reading direction. */
export function SalesTrendChart({
  data,
  currency,
  series,
}: {
  data: TrendDatum[];
  currency: string;
  series: { netSales: string; grossProfit: string | null };
}) {
  const locale = useLocale();
  const rtl = locale === "ar";
  const reduced = usePrefersReducedMotion();
  const fmt = (v: number) => money(v, currency, locale);
  const lines = [
    { key: "netSales" as const, name: series.netSales, color: "var(--viz-1)" },
    ...(series.grossProfit ? [{ key: "grossProfit" as const, name: series.grossProfit, color: "var(--viz-2)" }] : []),
  ];
  return (
    <div className={VIZ_VARS}>
      {lines.length > 1 ? (
        <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted" aria-hidden>
          {lines.map((l) => (
            <li key={l.key} className="flex items-center gap-1.5">
              <span className="h-0.5 w-4 rounded-full" style={{ background: l.color }} />
              {l.name}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="h-64 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
            <CartesianGrid vertical={false} stroke="var(--viz-grid)" />
            <XAxis
              dataKey="label"
              reversed={rtl}
              tick={{ fill: "var(--viz-ink)", fontSize: 11 }}
              tickLine={false}
              axisLine={{ stroke: "var(--border-strong)" }}
              interval="preserveStartEnd"
              minTickGap={18}
            />
            <YAxis
              orientation={rtl ? "right" : "left"}
              tick={{ fill: "var(--viz-ink)", fontSize: 11 }}
              tickFormatter={(v: number) => compactMoney(v, currency, locale)}
              tickLine={false}
              axisLine={false}
              width={44}
            />
            <Tooltip
              cursor={{ stroke: "var(--border-strong)", strokeWidth: 1 }}
              content={({ active, payload, label }) =>
                active && payload?.length ? (
                  <TooltipBox
                    label={String(label ?? "")}
                    rows={lines.map((l) => ({
                      name: l.name,
                      color: l.color,
                      value: fmt(Number(payload.find((p) => p.dataKey === l.key)?.value ?? 0)),
                    }))}
                  />
                ) : null
              }
            />
            {lines.map((l) => (
              <Line
                key={l.key}
                type="monotone"
                dataKey={l.key}
                name={l.name}
                stroke={l.color}
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                dot={false}
                activeDot={{ r: 4, fill: l.color, stroke: "var(--surface)", strokeWidth: 2 }}
                isAnimationActive={!reduced}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export interface BarDatum {
  label: string;
  value: number;
}

/** Ranked horizontal bars (one series, one colour), value printed at the bar end; bars grow from the start side. */
export function RankedBarChart({
  data,
  kind,
  currency,
  seriesName,
}: {
  data: BarDatum[];
  kind: "money" | "count";
  currency: string;
  seriesName: string;
}) {
  const locale = useLocale();
  const rtl = locale === "ar";
  const reduced = usePrefersReducedMotion();
  const fmt = (v: number) => (kind === "money" ? money(v, currency, locale) : new Intl.NumberFormat("en").format(v));
  const short = (v: number) => (kind === "money" ? compactMoney(v, currency, locale) : new Intl.NumberFormat("en").format(v));
  const height = data.length * 40 + 8;
  return (
    <div className={VIZ_VARS} style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: rtl ? 4 : 48, bottom: 4, left: rtl ? 48 : 4 }} barCategoryGap={12}>
          <XAxis type="number" hide reversed={rtl} domain={[0, "dataMax"]} />
          <YAxis
            type="category"
            dataKey="label"
            orientation={rtl ? "right" : "left"}
            width={112}
            tickLine={false}
            axisLine={false}
            tick={{ fill: "var(--foreground)", fontSize: 12 }}
            tickFormatter={(v: string) => (v.length > 16 ? `${v.slice(0, 15)}…` : v)}
          />
          <Tooltip
            cursor={{ fill: "var(--surface-2)" }}
            content={({ active, payload }) =>
              active && payload?.[0] ? (
                <TooltipBox
                  label={String((payload[0].payload as BarDatum).label)}
                  rows={[{ name: seriesName, color: "var(--viz-1)", value: fmt(Number(payload[0].value ?? 0)) }]}
                />
              ) : null
            }
          />
          <Bar dataKey="value" name={seriesName} fill="var(--viz-1)" barSize={16} radius={rtl ? [4, 0, 0, 4] : [0, 4, 4, 0]} isAnimationActive={!reduced}>
            <LabelList
              dataKey="value"
              position={rtl ? "left" : "right"}
              formatter={(v: unknown) => short(Number(v ?? 0))}
              style={{ fill: "var(--muted)", fontSize: 11 }}
            />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
