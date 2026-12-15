import { describe, expect, it } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import { excelSerial } from "@/lib/xlsx";
import { calculateOrderAmounts, calculateOrderProfit, summarizePayments } from "@/lib/finance";
import { parseMoney } from "@/lib/money";
import {
  agingBucket,
  buildProfitAndLoss,
  csvCell,
  csvText,
  formatCell,
  reportFileName,
  reportToCsv,
  reportToHtml,
  reportToXlsx,
  type ReportDocument,
} from "@/server/services/reports";

const kd = (s: string) => parseMoney(s)!;

describe("profit and loss: perfume fixture", () => {
  // 3 × perfume at 10.000 (cost 4.000), discount 2.000, delivery charged 2.000,
  // courier 1.500, packaging 1.000, payment processing 0.500.
  const amounts = calculateOrderAmounts({
    items: [{ quantity: 3, unitPriceMinor: kd("10.000"), unitCostMinor: kd("4.000") }],
    discountMinor: kd("2.000"),
    deliveryFeeMinor: kd("2.000"),
    courierCostMinor: kd("1.500"),
    packagingCostMinor: kd("1.000"),
    processingFeeMinor: kd("0.500"),
  });
  const paid = summarizePayments({ totalMinor: amounts.totalMinor, status: "completed", payments: [{ kind: "payment", amountMinor: amounts.totalMinor, status: "succeeded" }] });
  const order = calculateOrderProfit({
    totalMinor: amounts.totalMinor,
    taxMinor: amounts.taxMinor,
    allowanceMinor: paid.allowanceMinor,
    cogsMinor: amounts.cogsMinor,
    cogsComplete: amounts.cogsComplete,
    directCostsMinor: amounts.directCostsMinor,
  });
  const base = {
    netSalesMinor: order.netSalesMinor,
    cogsMinor: amounts.cogsMinor,
    packagingMinor: kd("1.000"),
    courierMinor: kd("1.500"),
    processingMinor: kd("0.500"),
    directCostsMinor: amounts.directCostsMinor,
    completedOrders: 1,
    estimatedOrders: 0,
    stockPurchasesMinor: kd("50.000"),
  };

  it("net sales 30, COGS 12, gross profit 18, direct costs 3, contribution 15", () => {
    const p = buildProfitAndLoss({ ...base, operatingExpenses: [] });
    expect(p.netSalesMinor).toBe(kd("30.000"));
    expect(p.cogsMinor).toBe(kd("12.000"));
    expect(p.grossProfitMinor).toBe(kd("18.000"));
    expect(p.directCosts.totalMinor).toBe(kd("3.000"));
    expect(p.directCosts.otherMinor).toBe(0);
    expect(p.contributionMinor).toBe(kd("15.000"));
    expect(p.contributionMinor).toBe(order.contributionMinor);
    expect(p.operatingProfitMinor).toBe(kd("15.000"));
    expect(p.grossMarginPercent).toBe(60);
    expect(p.estimated).toBe(false);
  });

  it("deducts operating expenses but never stock purchases", () => {
    const p = buildProfitAndLoss({
      ...base,
      operatingExpenses: [
        { name: "Ads", amountMinor: kd("4.000") },
        { name: "Rent", amountMinor: kd("6.000") },
      ],
    });
    expect(p.operatingExpensesMinor).toBe(kd("10.000"));
    expect(p.operatingProfitMinor).toBe(kd("5.000"));
    // Identity: operating profit = net sales − COGS − direct costs − operating expenses.
    expect(p.operatingProfitMinor).toBe(p.netSalesMinor - p.cogsMinor - p.directCosts.totalMinor - p.operatingExpensesMinor);
    expect(p.operatingExpenses.map((e) => e.name)).toEqual(["Rent", "Ads"]);
    expect(p.stockPurchasesMinor).toBe(kd("50.000"));
  });

  it("marks the statement estimated when an order has unknown costs", () => {
    const p = buildProfitAndLoss({ ...base, estimatedOrders: 1, operatingExpenses: [] });
    expect(p.estimated).toBe(true);
    expect(p.estimatedOrders).toBe(1);
  });
});

describe("aging buckets", () => {
  it.each([
    [0, "0_7"],
    [7, "0_7"],
    [8, "8_30"],
    [30, "8_30"],
    [31, "31_60"],
    [60, "31_60"],
    [61, "60_plus"],
    [400, "60_plus"],
  ] as const)("%i days → %s", (days, bucket) => {
    expect(agingBucket(days)).toBe(bucket);
  });
});

describe("CSV safety", () => {
  it("neutralises spreadsheet formulas", () => {
    expect(csvText("=HYPERLINK(\"http://x\")")).toBe(`"'=HYPERLINK(""http://x"")"`);
    expect(csvText("+96550000000")).toBe("'+96550000000");
    expect(csvText("-1")).toBe("'-1");
    expect(csvText("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(csvText("\tx")).toBe("'\tx");
  });
  it("quotes separators, quotes and line breaks", () => {
    expect(csvText("a,b")).toBe('"a,b"');
    expect(csvText('say "hi"')).toBe('"say ""hi"""');
    expect(csvText("line1\nline2")).toBe('"line1\nline2"');
    expect(csvText("عطر")).toBe("عطر");
  });
  it("writes money as exact decimals and numbers unformatted", () => {
    expect(csvCell(12345, "money", "KWD")).toBe("12.345");
    expect(csvCell(-1500, "money", "KWD")).toBe("-1.500");
    expect(csvCell(42.5, "percent", "KWD")).toBe("42.5");
    expect(csvCell("2026-12-01", "month", "KWD")).toBe("2026-12");
    expect(csvCell(null, "money", "KWD")).toBe("");
  });
});

const doc: ReportDocument = {
  key: "sales",
  title: "ملخص المبيعات",
  businessName: "=evil()",
  businessSlug: "rose-desserts",
  currency: "KWD",
  locale: "ar",
  periodLabel: "1 ديسمبر – 16 ديسمبر",
  periodSlug: "2026-12-01_2026-12-16",
  generatedAt: new Date("2026-12-16T09:00:00Z"),
  timeZone: "Asia/Kuwait",
  summary: [{ label: "صافي المبيعات", value: 30000, type: "money" }],
  sections: [
    {
      key: "sales",
      title: "حسب اليوم",
      columns: [
        { key: "date", label: "اليوم", type: "date" },
        { key: "orders", label: "الطلبات", type: "int" },
        { key: "netSales", label: "صافي المبيعات", type: "money" },
        { key: "share", label: "النسبة", type: "percent" },
      ],
      rows: [{ cells: { date: "2026-12-01", orders: 1, netSales: 30000, share: 62.5 } }],
      total: { cells: { date: "الإجمالي", orders: 1, netSales: 30000, share: 100 }, kind: "total" },
    },
  ],
  notes: ["<script>alert(1)</script>"],
  estimated: false,
  estimatedLabel: "تقديري",
};

describe("report exports", () => {
  it("CSV starts with a UTF-8 BOM, uses CRLF and escapes text", () => {
    const csv = reportToCsv(doc);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain("\r\n");
    expect(csv).toContain("'=evil()");
    expect(csv).toContain("2026-12-01,1,30.000,62.5");
    expect(csv).toContain("النسبة (%)");
    // A label in a date column (totals row) stays text.
    expect(csv).toContain("الإجمالي,1,30.000,100");
  });

  it("Excel keeps numbers as numbers with three decimals and an RTL sheet for Arabic", async () => {
    const files = unzipSync(new Uint8Array(await reportToXlsx(doc)));
    const sheet = strFromU8(files["xl/worksheets/sheet1.xml"]!);
    const styles = strFromU8(files["xl/styles.xml"]!);
    expect(sheet).toContain('rightToLeft="1"');
    expect(sheet).toContain('state="frozen"');
    // Row 5: date serial, 1 order, 30.000 KD, 62.5 %.
    const row5 = sheet.match(/<row r="5">(.*?)<\/row>/)![1]!;
    expect(row5).toContain(`<v>${excelSerial(new Date(Date.UTC(2026, 11, 1)))}</v>`);
    expect(row5).toMatch(/<c r="B5"[^>]*><v>1<\/v>/);
    expect(row5).toMatch(/<c r="C5"[^>]*><v>30<\/v>/);
    expect(row5).toMatch(/<c r="D5"[^>]*><v>0.625<\/v>/);
    expect(styles).toContain('formatCode="#,##0.000"');
    expect(styles).toContain('formatCode="yyyy-mm-dd"');
    // The totals label in the date column stays text.
    expect(sheet.match(/<row r="6">(.*?)<\/row>/)![1]).toContain("الإجمالي");
  });

  it("HTML is escaped and right-to-left for Arabic", () => {
    const html = reportToHtml(doc, "", "generated");
    expect(html).toContain('dir="rtl"');
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("الإجمالي");
  });

  it("file names carry the business slug, report and period", () => {
    expect(reportFileName(doc, "csv")).toBe("rose-desserts-sales-2026-12-01_2026-12-16.csv");
    expect(reportFileName({ ...doc, key: "profit_loss" }, "xlsx")).toBe("rose-desserts-profit-loss-2026-12-01_2026-12-16.xlsx");
  });

  it("formats cells with Latin digits", () => {
    expect(formatCell(62.5, "percent", "KWD", "ar")).toBe("62.5%");
    expect(formatCell(null, "money", "KWD", "ar")).toBe("—");
    expect(formatCell(1234, "int", "KWD", "en")).toBe("1,234");
  });
});
