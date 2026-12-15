import "server-only";
import ExcelJS from "exceljs";
import type { Tx } from "@/server/db";
import { AppError } from "@/server/errors";
import { can, tenantTx, type BusinessContext, type Permission } from "@/server/context";
import { hasFeature, type Feature } from "@/lib/entitlements";
import { ALLOWANCE_REASONS, calculateOperatingProfit, marginPercent, type RefundReason } from "@/lib/finance";
import { currencyInfo, divRound, formatMoney, toDecimalString } from "@/lib/money";
import { formatDate, formatNumber, formatPercent } from "@/lib/format";
import {
  bucketKey,
  bucketsFor,
  daysBetween,
  sharePercent,
  zonedEndExclusive,
  zonedStart,
  type Granularity,
  type ResolvedPeriod,
} from "@/lib/insights";
import { businessToday } from "./common";
import { canSeeCosts, canSeeMoney } from "./orders";
import { productNameSql } from "./metrics";

/**
 * Reports. Every figure is aggregated from records (orders, order items, payments, expenses, products);
 * profit maths goes through src/lib/finance. Each report is built once as a ReportDocument and the same
 * document is rendered on the page and exported as CSV, Excel and PDF, so the numbers always agree.
 */

export const REPORT_KEYS = [
  "sales",
  "profit_loss",
  "expenses",
  "payments",
  "outstanding",
  "products",
  "customers",
  "inventory",
  "channels",
] as const;
export type ReportKey = (typeof REPORT_KEYS)[number];

export function isReportKey(value: unknown): value is ReportKey {
  return typeof value === "string" && (REPORT_KEYS as readonly string[]).includes(value);
}

interface ReportDef {
  /** financial: reports.financial; sales: orders.read and permission to see order values. */
  kind: "financial" | "sales";
  features: Feature[];
  /** Extra permissions the underlying records need (row level security). */
  needs: Permission[];
  /** false = "as of today" report without a period. */
  period: boolean;
  grouping?: boolean;
}

export const REPORTS: Record<ReportKey, ReportDef> = {
  sales: { kind: "sales", features: ["reports"], needs: [], period: true, grouping: true },
  profit_loss: { kind: "financial", features: ["reports", "profit"], needs: ["expenses.read"], period: true },
  expenses: { kind: "financial", features: ["reports", "expenses"], needs: ["expenses.read"], period: true },
  payments: { kind: "financial", features: ["reports", "payments"], needs: ["payments.read"], period: true },
  outstanding: { kind: "financial", features: ["reports"], needs: [], period: false },
  products: { kind: "sales", features: ["advanced_reports"], needs: [], period: true },
  customers: { kind: "sales", features: ["advanced_reports"], needs: ["customers.read"], period: true },
  inventory: { kind: "financial", features: ["advanced_reports"], needs: ["products.read"], period: false },
  channels: { kind: "sales", features: ["advanced_reports"], needs: [], period: true },
};

export type ReportAccess = { ok: true } | { ok: false; reason: "forbidden" } | { ok: false; reason: "plan"; feature: Feature };

export function reportAccess(ctx: BusinessContext, key: ReportKey): ReportAccess {
  const def = REPORTS[key];
  const roleOk =
    def.kind === "financial" ? can(ctx, "reports.financial") && can(ctx, "orders.read") : can(ctx, "orders.read") && canSeeMoney(ctx);
  if (!roleOk || !def.needs.every((p) => can(ctx, p))) return { ok: false, reason: "forbidden" };
  const missing = def.features.find((f) => !hasFeature(ctx.entitlements, f));
  if (missing) return { ok: false, reason: "plan", feature: missing };
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Document model
// ---------------------------------------------------------------------------

export type CellType = "text" | "money" | "int" | "percent" | "date" | "month";
export type CellValue = string | number | null;

export interface ReportColumn {
  key: string;
  label: string;
  type: CellType;
}

export interface ReportRow {
  cells: Record<string, CellValue>;
  /** subtotal/total rows are bold; estimated rows carry a mark. */
  kind?: "subtotal" | "total";
  estimated?: boolean;
}

export interface ReportSection {
  key: string;
  title: string;
  columns: ReportColumn[];
  rows: ReportRow[];
  total?: ReportRow;
  emptyText?: string;
}

export interface ReportSummaryItem {
  label: string;
  value: CellValue;
  type: CellType;
  estimated?: boolean;
}

export interface ReportDocument {
  key: ReportKey;
  title: string;
  businessName: string;
  businessSlug: string;
  currency: string;
  locale: "ar" | "en";
  /** Human period label ("1 Dec 2026 – 16 Dec 2026" or "As of …"). */
  periodLabel: string;
  /** For file names: from_to, or the as-of date. */
  periodSlug: string;
  generatedAt: Date;
  timeZone: string;
  summary: ReportSummaryItem[];
  sections: ReportSection[];
  notes: string[];
  /** Some figures use incomplete product costs (shown as "estimated"). */
  estimated: boolean;
  estimatedLabel: string;
}

type Values = Record<string, string | number>;
export type Translate = (key: string, values?: Values) => string;

export interface ReportLabels {
  /** reports namespace */
  t: Translate;
  status: (s: string) => string;
  channel: (c: string) => string;
  method: (m: string) => string;
  refundReason: (r: string) => string;
  governorate: (g: string) => string;
}

export interface ReportOptions {
  period: ResolvedPeriod;
  group: Granularity;
  locale: "ar" | "en";
  labels: ReportLabels;
  now?: Date;
}

// ---------------------------------------------------------------------------
// Pure building blocks (exported for unit tests)
// ---------------------------------------------------------------------------

export interface PnlInput {
  /** Σ net sales of completed orders (total − tax − allowances). */
  netSalesMinor: number;
  /** Σ known cost of goods (item costs + customisation). */
  cogsMinor: number;
  packagingMinor: number;
  courierMinor: number;
  processingMinor: number;
  /** Σ direct costs as stored on the orders (packaging + courier + processing). */
  directCostsMinor: number;
  completedOrders: number;
  /** Completed orders with at least one unknown item cost. */
  estimatedOrders: number;
  /** Operating expense categories only (kind = 'operating'). */
  operatingExpenses: { name: string; amountMinor: number }[];
  /** Stock purchases: cash flow only, not deducted from profit. */
  stockPurchasesMinor: number;
}

export interface PnlStatement {
  netSalesMinor: number;
  cogsMinor: number;
  grossProfitMinor: number;
  directCosts: { packagingMinor: number; courierMinor: number; processingMinor: number; otherMinor: number; totalMinor: number };
  contributionMinor: number;
  operatingExpenses: { name: string; amountMinor: number }[];
  operatingExpensesMinor: number;
  operatingProfitMinor: number;
  grossMarginPercent: number | null;
  operatingMarginPercent: number | null;
  estimated: boolean;
  estimatedOrders: number;
  completedOrders: number;
  stockPurchasesMinor: number;
}

/**
 * Profit and loss from aggregated records:
 * gross profit = net sales − COGS; contribution = gross profit − direct costs;
 * operating profit = gross profit − direct costs − operating expenses (stock purchases excluded).
 */
export function buildProfitAndLoss(input: PnlInput): PnlStatement {
  const grossProfitMinor = input.netSalesMinor - input.cogsMinor;
  const parts = input.packagingMinor + input.courierMinor + input.processingMinor;
  const operatingExpensesMinor = input.operatingExpenses.reduce((s, e) => s + e.amountMinor, 0);
  const operatingProfitMinor = calculateOperatingProfit({
    grossProfitMinor,
    orderDirectCostsMinor: input.directCostsMinor,
    operatingExpensesMinor,
  });
  return {
    netSalesMinor: input.netSalesMinor,
    cogsMinor: input.cogsMinor,
    grossProfitMinor,
    directCosts: {
      packagingMinor: input.packagingMinor,
      courierMinor: input.courierMinor,
      processingMinor: input.processingMinor,
      otherMinor: input.directCostsMinor - parts,
      totalMinor: input.directCostsMinor,
    },
    contributionMinor: grossProfitMinor - input.directCostsMinor,
    operatingExpenses: [...input.operatingExpenses].sort((a, b) => b.amountMinor - a.amountMinor),
    operatingExpensesMinor,
    operatingProfitMinor,
    grossMarginPercent: marginPercent(grossProfitMinor, input.netSalesMinor),
    operatingMarginPercent: marginPercent(operatingProfitMinor, input.netSalesMinor),
    estimated: input.estimatedOrders > 0,
    estimatedOrders: input.estimatedOrders,
    completedOrders: input.completedOrders,
    stockPurchasesMinor: input.stockPurchasesMinor,
  };
}

export const AGING_BUCKETS = ["0_7", "8_30", "31_60", "60_plus"] as const;
export type AgingBucket = (typeof AGING_BUCKETS)[number];

/** Receivable aging buckets: 0–7, 8–30, 31–60, more than 60 days. */
export function agingBucket(days: number): AgingBucket {
  if (days <= 7) return "0_7";
  if (days <= 30) return "8_30";
  if (days <= 60) return "31_60";
  return "60_plus";
}

/**
 * Text for a CSV cell. Values that a spreadsheet would run as a formula (=, +, -, @, tab, CR at the start)
 * get a leading apostrophe; fields with separators, quotes or line breaks are quoted.
 */
export function csvText(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Date and month cells may hold a label instead (e.g. "Total" in a totals row): such values are text. */
const isIsoDateValue = (value: CellValue) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value);

function effectiveType(value: CellValue, type: CellType): CellType {
  return (type === "date" || type === "month") && !isIsoDateValue(value) ? "text" : type;
}

export function csvCell(value: CellValue, type: CellType, currency: string): string {
  if (value === null || value === undefined) return "";
  switch (effectiveType(value, type)) {
    case "money":
      return toDecimalString(Number(value), currency);
    case "int":
    case "percent":
      return String(value);
    case "month":
      return String(value).slice(0, 7);
    case "date":
      return String(value).slice(0, 10);
    default:
      return csvText(String(value));
  }
}

/** UTF-8 CSV with a byte-order mark so Excel opens Arabic correctly. Sections are separated by a blank line. */
export function reportToCsv(doc: ReportDocument): string {
  const lines: string[] = [];
  lines.push(csvText(doc.title), csvText(doc.businessName), csvText(doc.periodLabel));
  if (doc.estimated) lines.push(csvText(doc.estimatedLabel));
  for (const section of doc.sections) {
    lines.push("", csvText(section.title));
    lines.push(section.columns.map((c) => csvText(c.type === "percent" ? `${c.label} (%)` : c.label)).join(","));
    for (const row of [...section.rows, ...(section.total ? [section.total] : [])]) {
      lines.push(section.columns.map((c) => csvCell(row.cells[c.key] ?? null, c.type, doc.currency)).join(","));
    }
  }
  if (doc.notes.length) {
    lines.push("");
    for (const n of doc.notes) lines.push(csvText(n));
  }
  return `﻿${lines.join("\r\n")}\r\n`;
}

/** Display text for a cell (page, PDF). Money and numbers in Latin digits. */
export function formatCell(value: CellValue, type: CellType, currency: string, locale: string): string {
  if (value === null || value === undefined || value === "") return "—";
  switch (effectiveType(value, type)) {
    case "money":
      return formatMoney(Number(value), currency, { locale: locale === "en" ? "en" : "ar" });
    case "int":
      return formatNumber(Number(value), locale);
    case "percent":
      return formatPercent(Number(value), locale);
    case "date":
      return formatDate(String(value), locale);
    case "month":
      return new Intl.DateTimeFormat(locale === "ar" ? "ar-KW-u-nu-latn" : "en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(
        new Date(`${String(value).slice(0, 7)}-01T12:00:00Z`),
      );
    default:
      return String(value);
  }
}

function sheetName(title: string, used: Set<string>): string {
  const base = title.replace(/[[\]:*?/\\]/g, " ").trim().slice(0, 28) || "Sheet";
  let name = base;
  for (let i = 2; used.has(name); i++) name = `${base.slice(0, 26)} ${i}`;
  used.add(name);
  return name;
}

function excelValue(value: CellValue, type: CellType, currency: string): ExcelJS.CellValue {
  if (value === null || value === undefined || value === "") return null;
  switch (effectiveType(value, type)) {
    case "money":
      // Exact decimal string of the minor units, read as a number for Excel (display only).
      return Number(toDecimalString(Number(value), currency));
    case "int":
      return Number(value);
    case "percent":
      return Number(value) / 100;
    case "date":
    case "month": {
      const [y, m, d] = String(value).slice(0, 10).split("-").map(Number);
      return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
    }
    default:
      return String(value);
  }
}

/** Excel workbook: one sheet per section, numbers stored as numbers with the currency's decimals. */
export async function reportToXlsx(doc: ReportDocument): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Daftar";
  wb.created = doc.generatedAt;
  const decimals = currencyInfo(doc.currency).decimals;
  const moneyFmt = decimals > 0 ? `#,##0.${"0".repeat(decimals)}` : "#,##0";
  const formats: Record<CellType, string | undefined> = {
    money: moneyFmt,
    int: "#,##0",
    percent: "0.0%",
    date: "yyyy-mm-dd",
    month: "yyyy-mm",
    text: undefined,
  };
  const used = new Set<string>();
  const rtl = doc.locale === "ar";
  doc.sections.forEach((section, index) => {
    const ws = wb.addWorksheet(sheetName(section.title, used), { views: [{ rightToLeft: rtl, state: "frozen", ySplit: 4 }] });
    ws.addRow([`${doc.title} · ${section.title}`]).font = { bold: true, size: 13 };
    ws.addRow([`${doc.businessName} · ${doc.periodLabel}${doc.estimated ? ` · ${doc.estimatedLabel}` : ""}`]);
    ws.addRow([]);
    const header = ws.addRow(section.columns.map((c) => c.label));
    header.font = { bold: true };
    header.eachCell((cell) => {
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEFF4F2" } };
      cell.border = { bottom: { style: "thin", color: { argb: "FFCFD9D4" } } };
    });
    for (const row of [...section.rows, ...(section.total ? [section.total] : [])]) {
      const r = ws.addRow(section.columns.map((c) => excelValue(row.cells[c.key] ?? null, c.type, doc.currency)));
      if (row.kind) r.font = { bold: true };
      if (row.kind === "total") r.eachCell((cell) => (cell.border = { top: { style: "thin" } }));
    }
    section.columns.forEach((c, i) => {
      const col = ws.getColumn(i + 1);
      col.width = c.type === "text" ? 30 : 16;
      const fmt = formats[c.type];
      if (fmt) col.numFmt = fmt;
    });
    if (index === 0 && doc.notes.length) {
      ws.addRow([]);
      for (const n of doc.notes) ws.addRow([n]).font = { italic: true, color: { argb: "FF64716C" } };
    }
  });
  if (doc.sections.length === 0) wb.addWorksheet("Report").addRow([doc.title]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function esc(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** Self-contained, print-ready HTML (for the PDF). fontCss embeds the fonts so Arabic shapes correctly. */
export function reportToHtml(doc: ReportDocument, fontCss: string, generatedLabel: string): string {
  const dir = doc.locale === "ar" ? "rtl" : "ltr";
  const cell = (v: CellValue, type: CellType) => esc(formatCell(v, type, doc.currency, doc.locale));
  const numeric = (type: CellType) => type !== "text";
  const summary = doc.summary.length
    ? `<div class="summary">${doc.summary
        .map(
          (s) =>
            `<div class="tile"><div class="k">${esc(s.label)}</div><div class="v num">${cell(s.value, s.type)}${s.estimated ? ` <span class="est">${esc(doc.estimatedLabel)}</span>` : ""}</div></div>`,
        )
        .join("")}</div>`
    : "";
  const sections = doc.sections
    .map((s) => {
      const head = s.columns.map((c) => `<th class="${numeric(c.type) ? "n" : ""}">${esc(c.label)}</th>`).join("");
      const body = [...s.rows, ...(s.total ? [s.total] : [])]
        .map(
          (r) =>
            `<tr class="${r.kind ?? ""}">${s.columns
              .map((c, i) => `<td class="${numeric(c.type) ? "n num" : ""}">${cell(r.cells[c.key] ?? null, c.type)}${i === 0 && r.estimated ? ` <span class="est">*</span>` : ""}</td>`)
              .join("")}</tr>`,
        )
        .join("");
      const empty = s.rows.length === 0 && s.emptyText ? `<p class="muted">${esc(s.emptyText)}</p>` : "";
      return `<section><h2>${esc(s.title)}</h2>${empty || `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`}</section>`;
    })
    .join("");
  const notes = doc.notes.length ? `<ul class="notes">${doc.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : "";
  return `<!doctype html><html lang="${doc.locale}" dir="${dir}"><head><meta charset="utf-8"><title>${esc(doc.title)}</title><style>
${fontCss}
*{box-sizing:border-box}body{margin:0;font-family:"DocArabic","DocLatin",system-ui,sans-serif;color:#172520;font-size:11px;line-height:1.5}
.num{font-family:"DocLatin","DocArabic",system-ui,sans-serif;font-variant-numeric:tabular-nums;unicode-bidi:isolate}
header{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #145c4a;padding-bottom:8px;margin-bottom:12px}
h1{font-size:18px;margin:0}h2{font-size:13px;margin:16px 0 6px}.muted{color:#64716c}
.summary{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0}.tile{border:1px solid #e3e9e6;border-radius:6px;padding:6px 10px;min-width:130px}
.tile .k{color:#64716c;font-size:10px}.tile .v{font-size:14px;font-weight:700}
table{width:100%;border-collapse:collapse;page-break-inside:auto}tr{page-break-inside:avoid}
th,td{padding:4px 6px;border-bottom:1px solid #e3e9e6;text-align:start;vertical-align:top}th{background:#f1f5f3;font-weight:700;font-size:10px}
.n{text-align:end;white-space:nowrap}tr.subtotal td{font-weight:700}tr.total td{font-weight:700;border-top:1.5px solid #172520}
.est{display:inline-block;color:#95590a;font-size:9px;font-weight:400}.notes{color:#64716c;font-size:10px;padding-inline-start:16px}
</style></head><body><header><div><div class="muted">${esc(doc.businessName)}</div><h1>${esc(doc.title)}</h1><div>${esc(doc.periodLabel)}</div></div>
<div class="muted">${esc(generatedLabel)}</div></header>${doc.estimated ? `<p class="est">${esc(doc.estimatedLabel)}</p>` : ""}${summary}${sections}${notes}</body></html>`;
}

// ---------------------------------------------------------------------------
// Builders
// ---------------------------------------------------------------------------

interface Ctx {
  ctx: BusinessContext;
  tx: Tx;
  o: ReportOptions;
  t: Translate;
  lo: Date;
  hi: Date;
  today: string;
}

function col(t: Translate, key: string, type: CellType, label?: string): ReportColumn {
  return { key, type, label: label ?? t(`columns.${key}`) };
}

async function salesReport({ ctx, tx, o, t, lo, hi }: Ctx): Promise<Partial<ReportDocument>> {
  const tz = ctx.business.timezone;
  const days = await tx<
    { day: string; orders: number; subtotal: number; discount: number; delivery: number; allowance: number; tax: number; netSales: number }[]
  >`
    select (completed_at at time zone ${tz})::date as day, count(*)::int as orders,
           sum(subtotal_minor)::bigint as subtotal, sum(discount_minor)::bigint as discount,
           sum(delivery_fee_minor)::bigint as delivery, sum(allowance_minor)::bigint as allowance,
           sum(tax_minor)::bigint as tax, sum(net_sales_minor)::bigint as net_sales
    from app.orders
    where business_id = ${ctx.business.id} and status = 'completed' and deleted_at is null
      and completed_at >= ${lo} and completed_at < ${hi}
    group by 1`;
  const group = o.group;
  const buckets = new Map(
    bucketsFor(o.period, group).map((k) => [k, { orders: 0, subtotal: 0, discount: 0, delivery: 0, allowance: 0, tax: 0, netSales: 0 }]),
  );
  for (const d of days) {
    const b = buckets.get(bucketKey(d.day, group));
    if (!b) continue;
    b.orders += d.orders;
    b.subtotal += d.subtotal;
    b.discount += d.discount;
    b.delivery += d.delivery;
    b.allowance += d.allowance;
    b.tax += d.tax;
    b.netSales += d.netSales;
  }
  const totals = { orders: 0, subtotal: 0, discount: 0, delivery: 0, allowance: 0, tax: 0, netSales: 0 };
  for (const b of buckets.values()) for (const k of Object.keys(totals) as (keyof typeof totals)[]) totals[k] += b[k];
  const showTax = totals.tax > 0;
  const columns = [
    col(t, "date", group === "month" ? "month" : "date", t(`columns.${group === "day" ? "day" : group === "week" ? "weekOf" : "month"}`)),
    col(t, "orders", "int"),
    col(t, "itemSales", "money"),
    col(t, "discounts", "money"),
    col(t, "deliveryCharges", "money"),
    col(t, "allowances", "money"),
    col(t, "netSales", "money"),
    col(t, "averageOrder", "money"),
    ...(showTax ? [col(t, "taxCollected", "money")] : []),
  ];
  const row = (date: string | null, b: typeof totals) => ({
    date,
    orders: b.orders,
    itemSales: b.subtotal,
    discounts: b.discount,
    deliveryCharges: b.delivery,
    allowances: b.allowance,
    netSales: b.netSales,
    averageOrder: b.orders > 0 ? divRound(b.netSales, b.orders) : null,
    taxCollected: b.tax,
  });
  return {
    summary: [
      { label: t("columns.netSales"), value: totals.netSales, type: "money" },
      { label: t("columns.orders"), value: totals.orders, type: "int" },
      { label: t("columns.averageOrder"), value: totals.orders > 0 ? divRound(totals.netSales, totals.orders) : null, type: "money" },
    ],
    sections: [
      {
        key: "sales",
        title: t(`groups.${group}`),
        columns,
        // A first week or month that starts before the period is labelled from the period's first day.
        rows: [...buckets.entries()].map(([k, b]) => ({ cells: row(k < o.period.from ? o.period.from : k, b) })),
        total: { cells: { ...row(null, totals), date: t("total") }, kind: "total" },
      },
    ],
    notes: [t("notes.completedBasis"), t("notes.netSalesFormula"), ...(showTax ? [t("notes.taxExcluded")] : [])],
  };
}

async function profitLossReport({ ctx, tx, o, t, lo, hi }: Ctx): Promise<Partial<ReportDocument>> {
  const id = ctx.business.id;
  const [a] = await tx<
    {
      orders: number;
      estimated: number;
      netSales: number;
      cogs: number;
      direct: number;
      packaging: number;
      courier: number;
      processing: number;
    }[]
  >`
    select count(*)::int as orders, count(*) filter (where not cogs_complete)::int as estimated,
           coalesce(sum(net_sales_minor), 0)::bigint as net_sales, coalesce(sum(cogs_minor), 0)::bigint as cogs,
           coalesce(sum(direct_costs_minor), 0)::bigint as direct,
           coalesce(sum(coalesce(packaging_cost_minor, 0)), 0)::bigint as packaging,
           coalesce(sum(coalesce(courier_cost_minor, 0)), 0)::bigint as courier,
           coalesce(sum(coalesce(processing_fee_minor, 0)), 0)::bigint as processing
    from app.orders
    where business_id = ${id} and status = 'completed' and deleted_at is null and completed_at >= ${lo} and completed_at < ${hi}`;
  const expenses = await tx<{ nameAr: string; nameEn: string; kind: "operating" | "stock"; amount: number }[]>`
    select c.name_ar, c.name_en, c.kind, sum(e.amount_minor)::bigint as amount
    from app.expenses e join app.expense_categories c on c.id = e.category_id and c.business_id = e.business_id
    where e.business_id = ${id} and e.deleted_at is null and e.spent_on between ${o.period.from} and ${o.period.to}
    group by c.id, c.name_ar, c.name_en, c.kind`;
  const name = (e: { nameAr: string; nameEn: string }) => (o.locale === "en" ? e.nameEn : e.nameAr);
  const p = buildProfitAndLoss({
    netSalesMinor: a?.netSales ?? 0,
    cogsMinor: a?.cogs ?? 0,
    packagingMinor: a?.packaging ?? 0,
    courierMinor: a?.courier ?? 0,
    processingMinor: a?.processing ?? 0,
    directCostsMinor: a?.direct ?? 0,
    completedOrders: a?.orders ?? 0,
    estimatedOrders: a?.estimated ?? 0,
    operatingExpenses: expenses.filter((e) => e.kind === "operating").map((e) => ({ name: name(e), amountMinor: e.amount })),
    stockPurchasesMinor: expenses.filter((e) => e.kind === "stock").reduce((s, e) => s + e.amount, 0),
  });
  const line = (label: string, amount: number, extra: Partial<ReportRow> = {}): ReportRow => ({
    cells: { line: label, amount, shareOfSales: sharePercent(amount, p.netSalesMinor) },
    ...extra,
  });
  const rows: ReportRow[] = [
    line(t("pnl.netSales"), p.netSalesMinor, { kind: "subtotal" }),
    line(t("pnl.cogs"), -p.cogsMinor, { estimated: p.estimated }),
    line(t("pnl.grossProfit"), p.grossProfitMinor, { kind: "subtotal", estimated: p.estimated }),
    line(t("pnl.packaging"), -p.directCosts.packagingMinor),
    line(t("pnl.courier"), -p.directCosts.courierMinor),
    line(t("pnl.processing"), -p.directCosts.processingMinor),
    ...(p.directCosts.otherMinor !== 0 ? [line(t("pnl.otherDirect"), -p.directCosts.otherMinor)] : []),
    line(t("pnl.contribution"), p.contributionMinor, { kind: "subtotal", estimated: p.estimated }),
    ...p.operatingExpenses.map((e) => line(e.name, -e.amountMinor)),
    line(t("pnl.operatingExpenses"), -p.operatingExpensesMinor, { kind: "subtotal" }),
  ];
  return {
    estimated: p.estimated,
    summary: [
      { label: t("pnl.netSales"), value: p.netSalesMinor, type: "money" },
      { label: t("pnl.grossProfit"), value: p.grossProfitMinor, type: "money", estimated: p.estimated },
      { label: t("pnl.operatingProfit"), value: p.operatingProfitMinor, type: "money", estimated: p.estimated },
      { label: t("pnl.grossMargin"), value: p.grossMarginPercent, type: "percent", estimated: p.estimated },
    ],
    sections: [
      {
        key: "statement",
        title: t("pnl.statement"),
        columns: [col(t, "line", "text"), col(t, "amount", "money"), col(t, "shareOfSales", "percent")],
        rows,
        total: {
          cells: { line: t("pnl.operatingProfit"), amount: p.operatingProfitMinor, shareOfSales: p.operatingMarginPercent },
          kind: "total",
          estimated: p.estimated,
        },
      },
      {
        key: "memo",
        title: t("pnl.memo"),
        columns: [col(t, "line", "text"), col(t, "value", "text")],
        rows: [
          { cells: { line: t("pnl.completedOrders"), value: formatNumber(p.completedOrders, o.locale) } },
          { cells: { line: t("pnl.estimatedOrders"), value: formatNumber(p.estimatedOrders, o.locale) } },
          { cells: { line: t("pnl.stockPurchases"), value: formatMoney(p.stockPurchasesMinor, ctx.business.currency, { locale: o.locale }) } },
        ],
      },
    ],
    notes: [
      t("notes.completedBasis"),
      t("notes.pnlFormula"),
      t("notes.stockExcluded"),
      ...(p.estimated ? [t("notes.estimatedCosts", { count: p.estimatedOrders })] : []),
    ],
  };
}

async function expensesReport({ ctx, tx, o, t }: Ctx): Promise<Partial<ReportDocument>> {
  const rows = await tx<{ nameAr: string; nameEn: string; kind: "operating" | "stock"; count: number; amount: number }[]>`
    select c.name_ar, c.name_en, c.kind, count(e.id)::int as count, sum(e.amount_minor)::bigint as amount
    from app.expenses e join app.expense_categories c on c.id = e.category_id and c.business_id = e.business_id
    where e.business_id = ${ctx.business.id} and e.deleted_at is null and e.spent_on between ${o.period.from} and ${o.period.to}
    group by c.id, c.name_ar, c.name_en, c.kind
    order by amount desc`;
  const section = (kind: "operating" | "stock"): ReportSection => {
    const list = rows.filter((r) => r.kind === kind);
    const total = list.reduce((s, r) => s + r.amount, 0);
    const count = list.reduce((s, r) => s + r.count, 0);
    return {
      key: kind,
      title: t(`expenses.${kind}`),
      columns: [col(t, "category", "text"), col(t, "entries", "int"), col(t, "amount", "money"), col(t, "share", "percent")],
      rows: list.map((r) => ({
        cells: { category: o.locale === "en" ? r.nameEn : r.nameAr, entries: r.count, amount: r.amount, share: sharePercent(r.amount, total) },
      })),
      total: { cells: { category: t("total"), entries: count, amount: total, share: total > 0 ? 100 : null }, kind: "total" },
      emptyText: t("empty"),
    };
  };
  const operating = section("operating");
  const stock = section("stock");
  const opTotal = Number(operating.total?.cells.amount ?? 0);
  const stTotal = Number(stock.total?.cells.amount ?? 0);
  return {
    summary: [
      { label: t("expenses.operatingTotal"), value: opTotal, type: "money" },
      { label: t("expenses.stockTotal"), value: stTotal, type: "money" },
      { label: t("expenses.allSpending"), value: opTotal + stTotal, type: "money" },
    ],
    sections: [operating, stock],
    notes: [t("notes.stockExcluded")],
  };
}

async function paymentsReport({ ctx, tx, o, t, lo, hi }: Ctx): Promise<Partial<ReportDocument>> {
  const id = ctx.business.id;
  const methods = await tx<{ method: string; payments: number; collected: number; refunds: number; refunded: number }[]>`
    select method,
           count(*) filter (where kind = 'payment')::int as payments,
           coalesce(sum(amount_minor) filter (where kind = 'payment'), 0)::bigint as collected,
           count(*) filter (where kind = 'refund')::int as refunds,
           coalesce(sum(amount_minor) filter (where kind = 'refund'), 0)::bigint as refunded
    from app.payments
    where business_id = ${id} and status = 'succeeded' and paid_at >= ${lo} and paid_at < ${hi}
    group by method order by collected desc`;
  const reasons = await tx<{ refundReason: RefundReason; count: number; amount: number }[]>`
    select refund_reason, count(*)::int as count, sum(amount_minor)::bigint as amount
    from app.payments
    where business_id = ${id} and status = 'succeeded' and kind = 'refund' and paid_at >= ${lo} and paid_at < ${hi}
    group by refund_reason order by amount desc`;
  const collected = methods.reduce((s, m) => s + m.collected, 0);
  const refunded = methods.reduce((s, m) => s + m.refunded, 0);
  return {
    summary: [
      { label: t("payments.collected"), value: collected, type: "money" },
      { label: t("payments.refunded"), value: refunded, type: "money" },
      { label: t("payments.netCollected"), value: collected - refunded, type: "money" },
    ],
    sections: [
      {
        key: "methods",
        title: t("payments.byMethod"),
        columns: [
          col(t, "method", "text"),
          col(t, "payments", "int"),
          col(t, "collected", "money"),
          col(t, "refunds", "int"),
          col(t, "refunded", "money"),
          col(t, "net", "money"),
          col(t, "share", "percent"),
        ],
        rows: methods.map((m) => ({
          cells: {
            method: o.labels.method(m.method),
            payments: m.payments,
            collected: m.collected,
            refunds: m.refunds,
            refunded: m.refunded,
            net: m.collected - m.refunded,
            share: sharePercent(m.collected, collected),
          },
        })),
        total: {
          cells: {
            method: t("total"),
            payments: methods.reduce((s, m) => s + m.payments, 0),
            collected,
            refunds: methods.reduce((s, m) => s + m.refunds, 0),
            refunded,
            net: collected - refunded,
            share: collected > 0 ? 100 : null,
          },
          kind: "total",
        },
        emptyText: t("empty"),
      },
      {
        key: "refunds",
        title: t("payments.refundsByReason"),
        columns: [col(t, "reason", "text"), col(t, "refunds", "int"), col(t, "refunded", "money"), col(t, "reducesSales", "text")],
        rows: reasons.map((r) => ({
          cells: {
            reason: o.labels.refundReason(r.refundReason),
            refunds: r.count,
            refunded: r.amount,
            reducesSales: ALLOWANCE_REASONS.includes(r.refundReason) ? t("yes") : t("no"),
          },
        })),
        total: { cells: { reason: t("total"), refunds: reasons.reduce((s, r) => s + r.count, 0), refunded, reducesSales: null }, kind: "total" },
        emptyText: t("payments.noRefunds"),
      },
    ],
    notes: [t("notes.paymentsBasis"), t("notes.allowances")],
  };
}

async function outstandingReport({ ctx, tx, o, t, today }: Ctx): Promise<Partial<ReportDocument>> {
  const tz = ctx.business.timezone;
  const rows = await tx<
    { id: string; orderNumber: string; customerName: string | null; status: string; totalMinor: number; netPaid: number; outstandingMinor: number; basis: string }[]
  >`
    select o.id, o.order_number, o.customer_name, o.status, o.total_minor, (o.paid_minor - o.refunded_minor) as net_paid,
           o.outstanding_minor, coalesce((o.completed_at at time zone ${tz})::date, o.delivery_date, o.order_date) as basis
    from app.orders o
    where o.business_id = ${ctx.business.id} and o.deleted_at is null and o.outstanding_minor > 0
      and o.status not in ('draft', 'cancelled', 'returned')
    order by basis, o.order_number
    limit 2000`;
  const [owed] = await tx<{ count: number; amount: number }[]>`
    select count(*)::int as count, coalesce(sum(-outstanding_minor), 0)::bigint as amount
    from app.orders where business_id = ${ctx.business.id} and deleted_at is null and outstanding_minor < 0`;
  const detail = rows.map((r) => {
    const age = Math.max(0, daysBetween(r.basis, today));
    return { ...r, age, bucket: agingBucket(age) };
  });
  const total = detail.reduce((s, r) => s + r.outstandingMinor, 0);
  const byBucket = AGING_BUCKETS.map((b) => {
    const list = detail.filter((r) => r.bucket === b);
    const amount = list.reduce((s, r) => s + r.outstandingMinor, 0);
    return { cells: { bucket: t(`aging.${b}`), orders: list.length, amount, share: sharePercent(amount, total) } };
  });
  return {
    summary: [
      { label: t("outstanding.total"), value: total, type: "money" },
      { label: t("columns.orders"), value: detail.length, type: "int" },
      { label: t("outstanding.over30"), value: detail.filter((r) => r.age > 30).reduce((s, r) => s + r.outstandingMinor, 0), type: "money" },
      ...((owed?.count ?? 0) > 0 ? [{ label: t("outstanding.owedToCustomers"), value: owed!.amount, type: "money" as const }] : []),
    ],
    sections: [
      {
        key: "aging",
        title: t("outstanding.aging"),
        columns: [col(t, "bucket", "text"), col(t, "orders", "int"), col(t, "amount", "money"), col(t, "share", "percent")],
        rows: byBucket,
        total: { cells: { bucket: t("total"), orders: detail.length, amount: total, share: total > 0 ? 100 : null }, kind: "total" },
      },
      {
        key: "orders",
        title: t("outstanding.orders"),
        columns: [
          col(t, "order", "text"),
          col(t, "customer", "text"),
          col(t, "status", "text"),
          col(t, "since", "date"),
          col(t, "ageDays", "int"),
          col(t, "orderTotal", "money"),
          col(t, "paid", "money"),
          col(t, "outstanding", "money"),
        ],
        rows: [...detail]
          .sort((a, b) => b.age - a.age || b.outstandingMinor - a.outstandingMinor)
          .map((r) => ({
            cells: {
              order: r.orderNumber,
              customer: r.customerName ?? t("walkIn"),
              status: o.labels.status(r.status),
              since: r.basis,
              ageDays: r.age,
              orderTotal: r.totalMinor,
              paid: r.netPaid,
              outstanding: r.outstandingMinor,
            },
          })),
        emptyText: t("outstanding.none"),
      },
    ],
    notes: [t("notes.agingBasis")],
  };
}

async function productsReport({ ctx, tx, o, t, lo, hi }: Ctx): Promise<Partial<ReportDocument>> {
  const showCosts = canSeeCosts(ctx) && hasFeature(ctx.entitlements, "profit");
  const rows = await tx<{ name: string; units: number; orders: number; revenue: number; knownCost: number; missingUnits: number }[]>`
    select ${productNameSql(tx, o.locale)} as name, sum(i.quantity)::int as units, count(distinct o.id)::int as orders,
           sum(i.line_subtotal_minor)::bigint as revenue,
           coalesce(sum(i.unit_cost_minor * i.quantity), 0)::bigint as known_cost,
           coalesce(sum(i.quantity) filter (where i.unit_cost_minor is null), 0)::int as missing_units
    from app.orders o
    join app.order_items i on i.order_id = o.id
    left join app.products p on p.id = i.product_id
    where o.business_id = ${ctx.business.id} and o.status = 'completed' and o.deleted_at is null
      and o.completed_at >= ${lo} and o.completed_at < ${hi}
    group by 1, coalesce(i.product_id::text, 'item:' || i.name)
    order by revenue desc, name`;
  const revenue = rows.reduce((s, r) => s + r.revenue, 0);
  const cost = rows.reduce((s, r) => s + r.knownCost, 0);
  const units = rows.reduce((s, r) => s + r.units, 0);
  const missing = rows.reduce((s, r) => s + r.missingUnits, 0);
  const estimated = showCosts && missing > 0;
  const columns = [
    col(t, "product", "text"),
    col(t, "units", "int"),
    col(t, "orders", "int"),
    col(t, "itemSales", "money"),
    col(t, "share", "percent"),
    ...(showCosts ? [col(t, "cost", "money"), col(t, "grossProfit", "money"), col(t, "margin", "percent"), col(t, "missingCostUnits", "int")] : []),
  ];
  return {
    estimated,
    summary: [
      { label: t("columns.itemSales"), value: revenue, type: "money" },
      { label: t("columns.units"), value: units, type: "int" },
      ...(showCosts
        ? [{ label: t("columns.grossProfit"), value: revenue - cost, type: "money" as const, estimated }, { label: t("columns.margin"), value: marginPercent(revenue - cost, revenue), type: "percent" as const, estimated }]
        : []),
    ],
    sections: [
      {
        key: "products",
        title: t("products.performance"),
        columns,
        rows: rows.map((r) => ({
          estimated: showCosts && r.missingUnits > 0,
          cells: {
            product: r.name,
            units: r.units,
            orders: r.orders,
            itemSales: r.revenue,
            share: sharePercent(r.revenue, revenue),
            cost: r.knownCost,
            grossProfit: r.revenue - r.knownCost,
            margin: marginPercent(r.revenue - r.knownCost, r.revenue),
            missingCostUnits: r.missingUnits,
          },
        })),
        total: {
          kind: "total",
          estimated,
          cells: {
            product: t("total"),
            units,
            orders: null,
            itemSales: revenue,
            share: revenue > 0 ? 100 : null,
            cost,
            grossProfit: revenue - cost,
            margin: marginPercent(revenue - cost, revenue),
            missingCostUnits: missing,
          },
        },
        emptyText: t("empty"),
      },
    ],
    notes: [t("notes.completedBasis"), t("notes.itemSales"), ...(showCosts ? [t("notes.productCosts")] : [])],
  };
}

async function customersReport({ ctx, tx, t, lo, hi }: Ctx): Promise<Partial<ReportDocument>> {
  const id = ctx.business.id;
  const rows = await tx<{ name: string; phone: string | null; orders: number; netSales: number; lastAt: Date; isNew: boolean }[]>`
    with po as (
      select o.customer_id, o.net_sales_minor, o.completed_at from app.orders o
      where o.business_id = ${id} and o.status = 'completed' and o.deleted_at is null and o.customer_id is not null
        and o.completed_at >= ${lo} and o.completed_at < ${hi}
    ), agg as (
      select customer_id, count(*)::int as orders, sum(net_sales_minor)::bigint as net_sales, max(completed_at) as last_at
      from po group by customer_id
    ), firsts as (
      select o.customer_id, min(o.completed_at) as first_at from app.orders o
      where o.business_id = ${id} and o.status = 'completed' and o.deleted_at is null
        and o.customer_id in (select customer_id from agg)
      group by o.customer_id
    )
    select c.name, c.phone, a.orders, a.net_sales, a.last_at, (f.first_at >= ${lo}) as is_new
    from agg a join app.customers c on c.id = a.customer_id
    left join firsts f on f.customer_id = a.customer_id
    order by a.net_sales desc, c.name`;
  const [walkIn] = await tx<{ orders: number; netSales: number }[]>`
    select count(*)::int as orders, coalesce(sum(net_sales_minor), 0)::bigint as net_sales from app.orders
    where business_id = ${id} and status = 'completed' and deleted_at is null and customer_id is null
      and completed_at >= ${lo} and completed_at < ${hi}`;
  const group = (isNew: boolean) => {
    const list = rows.filter((r) => r.isNew === isNew);
    return { customers: list.length, orders: list.reduce((s, r) => s + r.orders, 0), netSales: list.reduce((s, r) => s + r.netSales, 0) };
  };
  const fresh = group(true);
  const returning = group(false);
  const allSales = fresh.netSales + returning.netSales + (walkIn?.netSales ?? 0);
  const mix = (label: string, g: { customers: number | null; orders: number; netSales: number }) => ({
    cells: { segment: label, customers: g.customers, orders: g.orders, netSales: g.netSales, share: sharePercent(g.netSales, allSales) },
  });
  return {
    summary: [
      { label: t("customers.active"), value: rows.length, type: "int" },
      { label: t("customers.new"), value: fresh.customers, type: "int" },
      { label: t("customers.returning"), value: returning.customers, type: "int" },
    ],
    sections: [
      {
        key: "mix",
        title: t("customers.newVsReturning"),
        columns: [col(t, "segment", "text"), col(t, "customers", "int"), col(t, "orders", "int"), col(t, "netSales", "money"), col(t, "share", "percent")],
        rows: [
          mix(t("customers.new"), fresh),
          mix(t("customers.returning"), returning),
          mix(t("customers.walkIn"), { customers: null, orders: walkIn?.orders ?? 0, netSales: walkIn?.netSales ?? 0 }),
        ],
        total: {
          kind: "total",
          cells: {
            segment: t("total"),
            customers: rows.length,
            orders: fresh.orders + returning.orders + (walkIn?.orders ?? 0),
            netSales: allSales,
            share: allSales > 0 ? 100 : null,
          },
        },
      },
      {
        key: "top",
        title: t("customers.top"),
        columns: [
          col(t, "customer", "text"),
          col(t, "phone", "text"),
          col(t, "orders", "int"),
          col(t, "netSales", "money"),
          col(t, "averageOrder", "money"),
          col(t, "lastOrder", "date"),
          col(t, "type", "text"),
        ],
        rows: rows.slice(0, 50).map((r) => ({
          cells: {
            customer: r.name,
            phone: r.phone,
            orders: r.orders,
            netSales: r.netSales,
            averageOrder: divRound(r.netSales, r.orders),
            lastOrder: new Intl.DateTimeFormat("en-CA", { timeZone: ctx.business.timezone }).format(r.lastAt),
            type: r.isNew ? t("customers.new") : t("customers.returning"),
          },
        })),
        emptyText: t("empty"),
      },
    ],
    notes: [t("notes.completedBasis"), t("notes.newCustomer")],
  };
}

async function inventoryReport({ ctx, tx, o, t }: Ctx): Promise<Partial<ReportDocument>> {
  const rows = await tx<{ product: string; variant: string | null; stock: number; cost: number | null }[]>`
    select ${o.locale === "en" ? tx`coalesce(p.name_en, p.name_ar)` : tx`p.name_ar`} as product, v.name as variant,
           coalesce(v.stock_quantity, p.stock_quantity)::int as stock, coalesce(v.cost_minor, p.cost_minor) as cost
    from app.products p
    left join app.product_variants v on v.product_id = p.id and v.is_active
    where p.business_id = ${ctx.business.id} and p.deleted_at is null and p.track_inventory
    order by product, v.sort nulls first, variant`;
  let value = 0;
  let units = 0;
  let unknown = 0;
  const list = rows.map((r) => {
    const counted = Math.max(0, r.stock);
    units += counted;
    const lineValue = r.cost === null ? null : r.cost * counted;
    if (lineValue !== null) value += lineValue;
    else if (counted > 0) unknown++;
    return {
      estimated: r.cost === null && counted > 0,
      cells: {
        product: r.product,
        variant: r.variant,
        stock: r.stock,
        unitCost: r.cost,
        stockValue: lineValue,
        note: r.stock < 0 ? t("inventory.negative") : r.cost === null ? t("inventory.costMissing") : null,
      },
    };
  });
  return {
    estimated: unknown > 0,
    summary: [
      { label: t("inventory.value"), value, type: "money", estimated: unknown > 0 },
      { label: t("inventory.units"), value: units, type: "int" },
      { label: t("inventory.unknownCost"), value: unknown, type: "int" },
    ],
    sections: [
      {
        key: "stock",
        title: t("inventory.valuation"),
        columns: [
          col(t, "product", "text"),
          col(t, "variant", "text"),
          col(t, "stock", "int"),
          col(t, "unitCost", "money"),
          col(t, "stockValue", "money"),
          col(t, "note", "text"),
        ],
        rows: list,
        total: { kind: "total", estimated: unknown > 0, cells: { product: t("total"), variant: null, stock: units, unitCost: null, stockValue: value, note: null } },
        emptyText: t("inventory.none"),
      },
    ],
    notes: [t("notes.inventoryBasis"), ...(unknown > 0 ? [t("notes.inventoryUnknown", { count: unknown })] : [])],
  };
}

async function channelsReport({ ctx, tx, o, t, lo, hi }: Ctx): Promise<Partial<ReportDocument>> {
  const id = ctx.business.id;
  const channels = await tx<{ key: string; orders: number; netSales: number }[]>`
    select coalesce(channel, 'unset') as key, count(*)::int as orders, sum(net_sales_minor)::bigint as net_sales
    from app.orders
    where business_id = ${id} and status = 'completed' and deleted_at is null and completed_at >= ${lo} and completed_at < ${hi}
    group by 1 order by net_sales desc`;
  const governorates = await tx<{ key: string; orders: number; netSales: number }[]>`
    select coalesce(case when fulfillment = 'delivery' then delivery_address ->> 'governorate' end, 'none') as key,
           count(*)::int as orders, sum(net_sales_minor)::bigint as net_sales
    from app.orders
    where business_id = ${id} and status = 'completed' and deleted_at is null and completed_at >= ${lo} and completed_at < ${hi}
    group by 1 order by net_sales desc`;
  const section = (key: string, title: string, list: typeof channels, label: (k: string) => string): ReportSection => {
    const orders = list.reduce((s, r) => s + r.orders, 0);
    const sales = list.reduce((s, r) => s + r.netSales, 0);
    return {
      key,
      title,
      columns: [
        col(t, "name", "text", t(`columns.${key === "channels" ? "channel" : "governorate"}`)),
        col(t, "orders", "int"),
        col(t, "shareOfOrders", "percent"),
        col(t, "netSales", "money"),
        col(t, "shareOfSales", "percent"),
        col(t, "averageOrder", "money"),
      ],
      rows: list.map((r) => ({
        cells: {
          name: label(r.key),
          orders: r.orders,
          shareOfOrders: sharePercent(r.orders, orders),
          netSales: r.netSales,
          shareOfSales: sharePercent(r.netSales, sales),
          averageOrder: r.orders > 0 ? divRound(r.netSales, r.orders) : null,
        },
      })),
      total: {
        kind: "total",
        cells: { name: t("total"), orders, shareOfOrders: orders > 0 ? 100 : null, netSales: sales, shareOfSales: sales > 0 ? 100 : null, averageOrder: orders > 0 ? divRound(sales, orders) : null },
      },
      emptyText: t("empty"),
    };
  };
  return {
    sections: [
      section("channels", t("channels.byChannel"), channels, (k) => (k === "unset" ? t("channels.unset") : o.labels.channel(k))),
      section("governorates", t("channels.byGovernorate"), governorates, (k) => (k === "none" ? t("channels.noGovernorate") : o.labels.governorate(k))),
    ],
    notes: [t("notes.completedBasis"), t("notes.governorateBasis")],
  };
}

const BUILDERS: Record<ReportKey, (c: Ctx) => Promise<Partial<ReportDocument>>> = {
  sales: salesReport,
  profit_loss: profitLossReport,
  expenses: expensesReport,
  payments: paymentsReport,
  outstanding: outstandingReport,
  products: productsReport,
  customers: customersReport,
  inventory: inventoryReport,
  channels: channelsReport,
};

/** Builds a report for the current user. Throws AppError("forbidden" | "plan_feature") when not allowed. */
export async function buildReport(ctx: BusinessContext, key: ReportKey, o: ReportOptions): Promise<ReportDocument> {
  const access = reportAccess(ctx, key);
  if (!access.ok) {
    throw access.reason === "plan" ? new AppError("plan_feature", access.feature, { feature: access.feature }) : new AppError("forbidden", key);
  }
  const def = REPORTS[key];
  const t = o.labels.t;
  const tz = ctx.business.timezone;
  const today = businessToday(ctx);
  const lo = zonedStart(o.period.from, tz);
  const hi = zonedEndExclusive(o.period.to, tz);
  const part = await tenantTx(ctx, (tx) => BUILDERS[key]({ ctx, tx, o, t, lo, hi, today }));
  const periodLabel = def.period
    ? t("periodRange", { from: formatDate(o.period.from, o.locale), to: formatDate(o.period.to, o.locale) })
    : t("asOf", { date: formatDate(today, o.locale) });
  return {
    key,
    title: t(`list.${key}.title`),
    businessName: ctx.business.name,
    businessSlug: ctx.business.slug,
    currency: ctx.business.currency,
    locale: o.locale,
    periodLabel,
    periodSlug: def.period ? `${o.period.from}_${o.period.to}` : today,
    generatedAt: o.now ?? new Date(),
    timeZone: tz,
    summary: part.summary ?? [],
    sections: part.sections ?? [],
    notes: part.notes ?? [],
    estimated: part.estimated ?? false,
    estimatedLabel: t("estimatedNote"),
  };
}

/** File name: business slug, report and period (ASCII only). */
export function reportFileName(doc: Pick<ReportDocument, "businessSlug" | "key" | "periodSlug">, ext: "csv" | "xlsx" | "pdf"): string {
  return `${doc.businessSlug}-${doc.key.replace(/_/g, "-")}-${doc.periodSlug}.${ext}`.replace(/[^a-zA-Z0-9._-]/g, "-");
}
