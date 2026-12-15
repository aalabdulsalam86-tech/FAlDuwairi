import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { DESKTOP_ONLY, expect, idFromUrl, test, UUID_PATH } from "./support/fixtures";
import { db } from "./support/db";
import { ar, fmt, kd } from "./support/i18n";
import { amountRow, changeStatus, createOrder, recordPayment } from "./support/orders";
import { seedProduct } from "./support/seed";
import { createConfirmedUser, deleteUser, seedBusiness, type E2EUser, type SeededBusiness } from "./support/users";

/**
 * One seller's month, in order: the official acceptance order (journeys 5, 6, 11), invoice and public link (7),
 * WhatsApp sharing (8), completion (9), collecting the balance (10), an expense (12), the profit report (13),
 * exports (19) and a refund (14). Steps depend on each other, so the block runs serially on desktop.
 */
test.describe.configure({ mode: "serial" });

test.describe("order money journey", () => {
  let owner: E2EUser;
  let biz: SeededBusiness;
  let orderId = "";
  let orderNumber = "";
  let invoiceId = "";
  let invoiceNumber = "";

  test.beforeAll(async () => {
    owner = await createConfirmedUser("money");
    biz = await seedBusiness(owner.id, { plan: "business" });
    await seedProduct(biz.id, { name: "عطر الورد الطائفي", priceMinor: 10000, costMinor: 4000 });
  });
  test.afterAll(async () => {
    await deleteUser(owner.id);
  });
  test.beforeEach(async ({ signIn }, info) => {
    test.skip(info.project.name !== "desktop", DESKTOP_ONLY);
    await signIn(owner);
  });

  const orderRow = async () => {
    const [o] = await db()<Record<string, number | string | boolean | null>[]>`
      select status, subtotal_minor, discount_minor, delivery_fee_minor, tax_minor, total_minor, paid_minor, refunded_minor,
             allowance_minor, outstanding_minor, payment_status, cogs_minor, cogs_complete, packaging_cost_minor,
             courier_cost_minor, processing_fee_minor, direct_costs_minor, net_sales_minor, gross_profit_minor, contribution_minor
      from app.orders where id = ${orderId}`;
    return o!;
  };

  test("J5/J6/J11 acceptance order: 3 perfumes, costs and deposit give the official figures", async ({ page }) => {
    const order = await createOrder(page, {
      customerName: "نوف",
      customerPhone: "30001236",
      lines: [{ product: "عطر الورد الطائفي", quantity: 3 }],
      discount: "2.000",
      deliveryFee: "2.000",
      packagingCost: "1.000",
      courierCost: "1.500",
      processingFee: "0.500",
      deposit: "10.000",
    });
    orderId = order.id;
    orderNumber = order.number;

    const f = ar.orders.form;
    const d = ar.orders.detail;
    // Customer-facing amounts.
    await expect(amountRow(page, f.subtotal)).toHaveText(kd("30.000"));
    await expect(amountRow(page, f.discount)).toHaveText(kd("-2.000"));
    await expect(amountRow(page, f.deliveryFee)).toHaveText(kd("2.000"));
    await expect(amountRow(page, f.total)).toHaveText(kd("30.000"));
    await expect(amountRow(page, d.paid)).toHaveText(kd("10.000"));
    await expect(amountRow(page, d.outstanding)).toHaveText(kd("20.000"));
    // Profit card (seller only).
    await expect(amountRow(page, d.netSales)).toHaveText(kd("30.000"));
    await expect(amountRow(page, d.productCosts)).toHaveText(kd("-12.000"));
    await expect(amountRow(page, d.grossProfit)).toHaveText(kd("18.000"));
    await expect(amountRow(page, f.packagingCost)).toHaveText(kd("-1.000"));
    await expect(amountRow(page, f.courierCost)).toHaveText(kd("-1.500"));
    await expect(amountRow(page, f.processingFee)).toHaveText(kd("-0.500"));
    await expect(amountRow(page, d.contribution)).toHaveText(kd("15.000"));
    await expect(page.getByText(d.profitNotRecognized)).toBeVisible();
    // The deposit taken with the order.
    await expect(page.getByRole("heading", { level: 1 })).toContainText(ar.statuses.payment.partially_paid);
    const deposit = page.getByRole("listitem").filter({ hasText: new RegExp(`^${ar.orders.payments.deposit}\\s*·\\s*${ar.statuses.method.cash}`) });
    await expect(deposit).toContainText(kd("10.000"));

    // Stored columns: other direct costs = packaging + courier + processing = 3.000.
    expect(await orderRow()).toEqual({
      status: "confirmed",
      subtotalMinor: 30000,
      discountMinor: 2000,
      deliveryFeeMinor: 2000,
      taxMinor: 0,
      totalMinor: 30000,
      paidMinor: 10000,
      refundedMinor: 0,
      allowanceMinor: 0,
      outstandingMinor: 20000,
      paymentStatus: "partially_paid",
      cogsMinor: 12000,
      cogsComplete: true,
      packagingCostMinor: 1000,
      courierCostMinor: 1500,
      processingFeeMinor: 500,
      directCostsMinor: 3000,
      netSalesMinor: 30000,
      grossProfitMinor: 18000,
      contributionMinor: 15000,
    });
    const payments = await db()<{ kind: string; amountMinor: number; isDeposit: boolean }[]>`
      select kind, amount_minor, is_deposit from app.payments where order_id = ${orderId}`;
    expect(payments).toEqual([{ kind: "payment", amountMinor: 10000, isDeposit: true }]);
  });

  test("J7 issues an invoice whose customer link opens without signing in", async ({ page, browser, baseURL }) => {
    await page.goto(`/app/orders/${orderId}`);
    await page.getByRole("button", { name: ar.invoices.order.issue, exact: true }).click();
    await page.waitForURL(UUID_PATH("/app/invoices"));
    invoiceId = idFromUrl(page);
    const [inv] = await db()<{ invoiceNumber: string; orderId: string; totalMinor: number; status: string }[]>`
      select invoice_number, order_id, total_minor, status from app.invoices where id = ${invoiceId}`;
    expect(inv).toMatchObject({ orderId, totalMinor: 30000, status: "issued" });
    invoiceNumber = inv!.invoiceNumber;
    await expect(page.getByText(fmt(ar.invoices.issued, { number: invoiceNumber }))).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toContainText(invoiceNumber);

    // The invoice QR code points at the customer link, so issuing creates one (shown in "رابط العميل").
    await expect(page.getByRole("heading", { name: ar.invoices.links.title })).toBeVisible();
    const url = await page.getByLabel(ar.invoices.links.linkLabel, { exact: true }).inputValue();
    const path = new URL(url).pathname;
    expect(path).toMatch(/^\/invoice\/[A-Za-z0-9_-]{20,}$/);

    // A stranger with the link (no session) sees the invoice, and only the invoice.
    const anon = await browser.newContext({ baseURL });
    try {
      const pub = await anon.newPage();
      await pub.goto(path);
      await expect(pub).toHaveURL(new RegExp(`${path}$`));
      await expect(pub.getByRole("heading", { level: 1, name: fmt(ar.publicPages.invoice.title, { number: invoiceNumber }) })).toBeAttached();
      const doc = pub.getByRole("region", { name: fmt(ar.publicPages.invoice.title, { number: invoiceNumber }) });
      await expect(doc).toContainText(invoiceNumber);
      await expect(doc).toContainText("نوف");
      await expect(doc).toContainText("30.000");
      await expect(doc).not.toContainText("12.000"); // product costs stay private
      // An unknown token is a plain 404.
      const missing = await pub.goto(path.replace(/.$/, (c) => (c === "A" ? "B" : "A")));
      expect(missing?.status()).toBe(404);
    } finally {
      await anon.close();
    }
    const [token] = await db()<{ lastAccessedAt: Date | null }[]>`
      select last_accessed_at from app.public_access_tokens where resource_type = 'invoice' and resource_id = ${invoiceId} and revoked_at is null`;
    expect(token?.lastAccessedAt).not.toBeNull();
  });

  test("J8 offers WhatsApp click-to-chat and logs what the seller did", async ({ page, context }) => {
    // Never leave the app: any navigation to wa.me is aborted, the link itself is checked instead.
    await context.route(/^https:\/\/(api\.)?wa\.me\//, (route) => route.abort());
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const w = ar.orders.whatsapp;

    await page.goto(`/app/orders/${orderId}`);
    await page.getByRole("button", { name: w.button, exact: true }).click();
    await page.getByRole("menuitem", { name: w.templates.order_confirmation }).click();
    const dialog = page.getByRole("dialog", { name: w.templates.order_confirmation });
    await expect(dialog.getByRole("textbox", { name: w.message })).toHaveValue(new RegExp(orderNumber));
    await expect(dialog.getByRole("textbox", { name: w.message })).toHaveValue(/30\.000/);
    const open = dialog.getByRole("link", { name: w.open });
    const href = (await open.getAttribute("href")) ?? "";
    // Demo-range numbers (+965 3000 xxxx) are fictional, so the seller picks the chat inside WhatsApp.
    expect(href.startsWith("https://wa.me/?text=")).toBe(true);
    expect(decodeURIComponent(href.split("text=")[1] ?? "")).toContain(orderNumber);
    await expect(open).toHaveAttribute("target", "_blank");

    // "Open WhatsApp" without leaving: cancel the browser navigation, keep the app's click handler (it logs).
    await open.evaluate((a) => a.addEventListener("click", (e) => e.preventDefault()));
    await open.dispatchEvent("click");
    await dialog.getByRole("button", { name: ar.common.copy, exact: true }).click();
    await expect(page.getByText(ar.common.copied)).toBeVisible();

    const events = () => db()<{ templateKey: string; action: string; createdBy: string }[]>`
      select template_key, action, created_by from app.communication_events where order_id = ${orderId} order by created_at`;
    await expect.poll(async () => (await events()).map((e) => `${e.templateKey}:${e.action}`)).toEqual([
      "order_confirmation:link_opened",
      "order_confirmation:copied",
    ]);
    expect((await events()).every((e) => e.createdBy === owner.id)).toBe(true);

    // The order history shows what was done (never "delivered").
    await page.reload();
    await expect(page.getByText(`${w.templates.order_confirmation} · ${w.actions.link_opened}`)).toBeVisible();

    // The invoice page shares the customer link the same way.
    await page.goto(`/app/invoices/${invoiceId}`);
    await page.getByRole("button", { name: ar.invoices.detail.whatsapp, exact: true }).click();
    const share = page.getByRole("dialog", { name: w.templates.invoice });
    await expect(share.getByRole("textbox", { name: w.message })).toHaveValue(/\/invoice\//);
    await share.getByRole("button", { name: ar.common.copy, exact: true }).click();
    await expect.poll(async () => (await events()).map((e) => `${e.templateKey}:${e.action}`)).toContain("invoice:copied");
  });

  test("J9 completes the order through its status steps", async ({ page }) => {
    await page.goto(`/app/orders/${orderId}`);
    await changeStatus(page, "preparing");
    await changeStatus(page, "ready");
    await changeStatus(page, "out_for_delivery");
    await changeStatus(page, "completed");
    await expect(page.getByRole("heading", { level: 1 })).toContainText(ar.statuses.order.completed);
    await expect(page.getByText(ar.orders.detail.profitNotRecognized)).toBeHidden();

    const [o] = await db()<{ status: string; completedAt: Date | null; deliveredAt: Date | null }[]>`
      select status, completed_at, delivered_at from app.orders where id = ${orderId}`;
    expect(o!.status).toBe("completed");
    expect(o!.completedAt).not.toBeNull();
    expect(o!.deliveredAt).not.toBeNull();
    const history = await db()<{ toStatus: string }[]>`
      select to_status from app.order_status_history where order_id = ${orderId} order by created_at, id`;
    expect(history.map((h) => h.toStatus)).toEqual(["confirmed", "preparing", "ready", "out_for_delivery", "completed"]);
  });

  test("J10 collects the remaining balance", async ({ page }) => {
    await page.goto(`/app/orders/${orderId}`);
    await page.getByRole("button", { name: ar.orders.payments.record, exact: true }).click();
    const dialog = page.getByRole("dialog", { name: ar.orders.payments.record });
    await expect(dialog.locator("#pay-amount")).toHaveValue("20.000"); // suggested: what is still owed
    await dialog.locator("#pay-method").selectOption("knet");
    await dialog.getByRole("button", { name: ar.common.save, exact: true }).click();
    await expect(page.getByText(ar.orders.payments.paymentRecorded)).toBeVisible();

    await expect(page.getByRole("heading", { level: 1 })).toContainText(ar.statuses.payment.paid);
    await expect(amountRow(page, ar.orders.detail.paid)).toHaveText(kd("30.000"));
    await expect(amountRow(page, ar.orders.detail.outstanding)).toHaveText(kd("0.000"));
    expect(await orderRow()).toMatchObject({ paidMinor: 30000, outstandingMinor: 0, paymentStatus: "paid" });
    const payments = await db()<{ amountMinor: number; isDeposit: boolean; method: string }[]>`
      select amount_minor, is_deposit, method from app.payments where order_id = ${orderId} order by paid_at, created_at`;
    expect(payments).toEqual([
      { amountMinor: 10000, isDeposit: true, method: "cash" },
      { amountMinor: 20000, isDeposit: false, method: "knet" },
    ]);
  });

  test("J12 adds an operating expense", async ({ page }) => {
    await page.goto("/app/expenses");
    await page.getByRole("button", { name: ar.expenses.add, exact: true }).first().click();
    const dialog = page.getByRole("dialog", { name: ar.expenses.form.addTitle });
    await dialog.locator("#exp-amount").fill("5.000");
    await dialog.locator("#exp-category").selectOption({ label: "إعلانات" });
    await dialog.locator("#exp-desc").fill("إعلان إنستغرام لنهاية الأسبوع");
    await dialog.getByRole("button", { name: ar.common.save, exact: true }).click();
    await expect(page.getByText(ar.expenses.form.saved)).toBeVisible();
    await expect(page.getByRole("table").getByText("إعلان إنستغرام لنهاية الأسبوع")).toBeVisible();

    const rows = await db()<{ amountMinor: number; key: string; kind: string; today: boolean }[]>`
      select e.amount_minor, c.key, c.kind, e.spent_on = (now() at time zone 'Asia/Kuwait')::date as today
      from app.expenses e join app.expense_categories c on c.id = e.category_id where e.business_id = ${biz.id}`;
    expect(rows).toEqual([{ amountMinor: 5000, key: "advertising", kind: "operating", today: true }]);
  });

  /** Summary card value on a report page. */
  const summary = (page: Page, label: string) =>
    page.locator("dt").filter({ hasText: new RegExp(`^${label}$`) }).locator("xpath=following-sibling::dd[1]");
  /** Amount cell of a statement row. */
  const statement = (page: Page, label: string) =>
    page.getByRole("row").filter({ has: page.getByRole("rowheader", { name: label, exact: true }) }).getByRole("cell").first();

  test("J13 profit and loss report matches the order and the expense", async ({ page }) => {
    await page.goto("/app/reports/profit_loss?period=this_month");
    const pnl = ar.reports.pnl;
    await expect(summary(page, pnl.netSales)).toHaveText(kd("30.000"));
    await expect(summary(page, pnl.grossProfit)).toHaveText(kd("18.000"));
    await expect(summary(page, pnl.operatingProfit)).toHaveText(kd("10.000"));
    await expect(summary(page, pnl.grossMargin)).toHaveText(/^60(\.0)?%$/);
    await expect(statement(page, pnl.cogs)).toHaveText(kd("-12.000"));
    await expect(statement(page, pnl.packaging)).toHaveText(kd("-1.000"));
    await expect(statement(page, pnl.courier)).toHaveText(kd("-1.500"));
    await expect(statement(page, pnl.processing)).toHaveText(kd("-0.500"));
    await expect(statement(page, pnl.contribution)).toHaveText(kd("15.000"));
    await expect(statement(page, "إعلانات")).toHaveText(kd("-5.000"));
    await expect(statement(page, pnl.operatingExpenses)).toHaveText(kd("-5.000"));

    // Same figures straight from the records.
    const [sums] = await db()<{ net: number; gross: number; contribution: number; orders: number }[]>`
      select coalesce(sum(net_sales_minor), 0)::int as net, coalesce(sum(gross_profit_minor), 0)::int as gross,
             coalesce(sum(contribution_minor), 0)::int as contribution, count(*)::int as orders
      from app.orders where business_id = ${biz.id} and status = 'completed'`;
    expect(sums).toEqual({ net: 30000, gross: 18000, contribution: 15000, orders: 1 });
  });

  test("J19 exports the report and the customer list as CSV", async ({ page }) => {
    await page.goto("/app/reports/profit_loss?period=this_month");
    const [reportDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("link", { name: fmt(ar.reports.downloadAs, { format: ar.reports.formats.csv }) }).click(),
    ]);
    expect(reportDownload.suggestedFilename()).toMatch(new RegExp(`^${biz.slug}-profit-loss-.+\\.csv$`));
    const csv = await readFile((await reportDownload.path())!, "utf8");
    expect(csv.charCodeAt(0)).toBe(0xfeff); // BOM so Excel reads Arabic correctly
    const lines = csv.slice(1).split("\r\n");
    expect(lines[0]).toBe(ar.reports.list.profit_loss.title);
    expect(lines).toContain(`${ar.reports.columns.line},${ar.reports.columns.amount},${ar.reports.columns.shareOfSales} (%)`);
    const line = (label: string) => lines.find((l) => l.startsWith(`${label},`));
    expect(line(ar.reports.pnl.netSales)).toMatch(/^[^,]+,30\.000,100(\.0)?$/);
    expect(line(ar.reports.pnl.cogs)).toMatch(/^[^,]+,-12\.000,/);
    expect(line(ar.reports.pnl.contribution)).toMatch(/^[^,]+,15\.000,/);
    expect(line(ar.reports.pnl.operatingProfit)).toMatch(/^[^,]+,10\.000,/);

    await page.goto("/app/customers");
    await page.getByRole("button", { name: ar.customers.more, exact: true }).click();
    const [customersDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("menuitem", { name: ar.customers.export.button }).click(),
    ]);
    expect(customersDownload.suggestedFilename()).toMatch(/^customers-\d{4}-\d{2}-\d{2}\.csv$/);
    const text = (await readFile((await customersDownload.path())!, "utf8")).replace(/^﻿/, "");
    const [header, ...rows] = text.trim().split(/\r?\n/);
    const h = ar.customers.export.headers;
    expect(header!.split(",")).toEqual([
      h.name, h.phone, h.whatsapp, h.instagram, h.email, h.area, h.orders, h.spent, h.outstanding,
      h.firstOrder, h.lastOrder, h.tags, h.notes, h.createdAt,
    ]);
    expect(rows).toHaveLength(1);
    const cells = rows[0]!.split(",");
    // Cells starting with + = - @ get a leading apostrophe (spreadsheet formula guard; the importer strips it).
    expect(cells.slice(0, 3)).toEqual(["نوف", "'+96530001236", "'+96530001236"]);
    expect(cells[6]).toBe("1");
    expect(cells.slice(7, 9)).toEqual(["30.000", "0.000"]);
  });

  test("J14 refunds part of a completed order and the report follows", async ({ page }) => {
    await page.goto(`/app/orders/${orderId}`);
    // More than was collected is refused.
    await page.getByRole("button", { name: ar.orders.payments.recordRefund, exact: true }).click();
    let dialog = page.getByRole("dialog", { name: ar.orders.payments.recordRefund });
    await dialog.locator("#pay-amount").fill("31.000");
    await dialog.locator("#pay-reason").selectOption("compensation");
    await dialog.getByRole("button", { name: ar.common.save, exact: true }).click();
    await expect(dialog.getByText(ar.errors.refundExceedsPaid)).toBeVisible();
    await dialog.getByRole("button", { name: ar.common.close }).click();

    await recordPayment(page, { kind: "refund", amount: "2.000", refundReason: "compensation" });
    await expect(page.getByRole("heading", { level: 1 })).toContainText(ar.statuses.payment.partially_refunded);
    await expect(amountRow(page, ar.orders.detail.refunded)).toHaveText(kd("-2.000"));
    await expect(amountRow(page, ar.orders.detail.outstanding)).toHaveText(kd("0.000"));
    await expect(amountRow(page, ar.orders.detail.netSales)).toHaveText(kd("28.000"));
    await expect(amountRow(page, ar.orders.detail.contribution)).toHaveText(kd("13.000"));
    dialog = page.getByRole("listitem").filter({ hasText: ar.statuses.refundReason.compensation });
    await expect(dialog).toContainText(kd("-2.000"));

    expect(await orderRow()).toMatchObject({
      paidMinor: 30000,
      refundedMinor: 2000,
      allowanceMinor: 2000,
      outstandingMinor: 0,
      paymentStatus: "partially_refunded",
      netSalesMinor: 28000,
      grossProfitMinor: 16000,
      contributionMinor: 13000,
    });
    const [refund] = await db()<{ amountMinor: number; refundReason: string }[]>`
      select amount_minor, refund_reason from app.payments where order_id = ${orderId} and kind = 'refund'`;
    expect(refund).toEqual({ amountMinor: 2000, refundReason: "compensation" });

    await page.goto("/app/reports/profit_loss?period=this_month");
    await expect(summary(page, ar.reports.pnl.netSales)).toHaveText(kd("28.000"));
    await expect(summary(page, ar.reports.pnl.operatingProfit)).toHaveText(kd("8.000"));
  });
});
