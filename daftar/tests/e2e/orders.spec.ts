import { byId, DESKTOP_ONLY, expect, test, UUID_PATH, idFromUrl } from "./support/fixtures";
import { db } from "./support/db";
import { ar, fmt, kd } from "./support/i18n";
import { amountRow, cancelOrReturn, changeStatus, createOrder, fillOrderForm, recordPayment, saveButton } from "./support/orders";
import { orderUsage, seedProduct, setOrderUsage } from "./support/seed";
import { createConfirmedUser, deleteUser, seedBusiness, type E2EUser, type SeededBusiness } from "./support/users";

// Journeys 3–6 (catalogue, customers, orders, deposits), 15 (inventory) and 16 (Free plan order limit).

test.describe("catalogue, customers and orders", () => {
  let owner: E2EUser;
  let biz: SeededBusiness;

  test.beforeAll(async () => {
    owner = await createConfirmedUser("orders");
    biz = await seedBusiness(owner.id, { plan: "business" });
    await seedProduct(biz.id, { name: "عطر المسك الأبيض", priceMinor: 8500, costMinor: 3000 });
  });
  test.afterAll(async () => {
    await deleteUser(owner.id);
  });
  test.beforeEach(async ({ signIn }) => {
    await signIn(owner);
  });

  test("J3 creates a product with price and cost", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", DESKTOP_ONLY);
    const p = ar.products.form;
    await page.goto("/app/products/new");
    await expect(page.getByRole("heading", { level: 1, name: p.newTitle })).toBeVisible();
    await byId(page, "nameAr").fill("عطر العود الملكي");
    await byId(page, "price").fill("10.000");
    await byId(page, "cost").fill("4.000");
    await page.getByRole("button", { name: p.create, exact: true }).click();

    await page.waitForURL(UUID_PATH("/app/products"));
    await expect(page.getByText(p.created)).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "عطر العود الملكي" })).toBeVisible();
    await expect(page.getByText(kd("10.000")).first()).toBeVisible();

    const [row] = await db()<{ nameAr: string; priceMinor: number; costMinor: number | null; businessId: string }[]>`
      select name_ar, price_minor, cost_minor, business_id from app.products where id = ${idFromUrl(page)}`;
    expect(row).toEqual({ nameAr: "عطر العود الملكي", priceMinor: 10000, costMinor: 4000, businessId: biz.id });
  });

  test("J4 adds a customer", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", DESKTOP_ONLY);
    const c = ar.customers;
    await page.goto("/app/customers");
    await page.getByRole("button", { name: c.newCustomer, exact: true }).click();
    const dialog = page.getByRole("dialog", { name: c.form.newTitle });
    await dialog.locator("#customer-name").fill("مريم الصباحية");
    await dialog.locator("#customer-phone").fill("30001234");
    await dialog.getByRole("button", { name: ar.common.save, exact: true }).click();

    await page.waitForURL(UUID_PATH("/app/customers"));
    await expect(page.getByText(c.form.created)).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "مريم الصباحية" })).toBeVisible();

    const [row] = await db()<{ name: string; phone: string; businessId: string }[]>`
      select name, phone, business_id from app.customers where id = ${idFromUrl(page)}`;
    expect(row).toEqual({ name: "مريم الصباحية", phone: "+96530001234", businessId: biz.id });
  });

  // Order entry is the core mobile journey, so it runs on both projects.
  test("J5 creates a confirmed order from a catalogue product", async ({ page }) => {
    const order = await createOrder(page, {
      customerName: "سارة",
      customerPhone: "30001235",
      lines: [{ product: "عطر المسك الأبيض", quantity: 2 }],
      fulfillment: "pickup",
    });

    const h1 = page.getByRole("heading", { level: 1 });
    await expect(h1).toContainText(order.number);
    await expect(h1).toContainText(ar.statuses.order.confirmed);
    await expect(h1).toContainText(ar.statuses.payment.unpaid);
    await expect(amountRow(page, ar.orders.form.subtotal)).toHaveText(kd("17.000"));
    await expect(amountRow(page, ar.orders.form.total)).toHaveText(kd("17.000"));
    await expect(amountRow(page, ar.orders.detail.outstanding)).toHaveText(kd("17.000"));

    const [o] = await db()<{ businessId: string; status: string; totalMinor: number; outstandingMinor: number; fulfillment: string; customerId: string | null }[]>`
      select business_id, status, total_minor, outstanding_minor, fulfillment, customer_id from app.orders where id = ${order.id}`;
    expect(o).toMatchObject({ businessId: biz.id, status: "confirmed", totalMinor: 17000, outstandingMinor: 17000, fulfillment: "pickup" });
    const items = await db()<{ quantity: number; unitPriceMinor: number; unitCostMinor: number; productId: string | null }[]>`
      select quantity, unit_price_minor, unit_cost_minor, product_id from app.order_items where order_id = ${order.id}`;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ quantity: 2, unitPriceMinor: 8500, unitCostMinor: 3000 });
    expect(items[0]!.productId).not.toBeNull();
    // A new phone number creates the customer automatically.
    const [cust] = await db()<{ name: string; phone: string }[]>`select name, phone from app.customers where id = ${o!.customerId}`;
    expect(cust).toEqual({ name: "سارة", phone: "+96530001235" });
  });

  test("J6 records a deposit from the order page", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", DESKTOP_ONLY);
    const order = await createOrder(page, { customerName: "هيا", lines: [{ product: "عطر المسك الأبيض" }], fulfillment: "pickup" });
    await recordPayment(page, { amount: "3.000" });

    await expect(page.getByRole("heading", { level: 1 })).toContainText(ar.statuses.payment.partially_paid);
    await expect(amountRow(page, ar.orders.detail.paid)).toHaveText(kd("3.000"));
    await expect(amountRow(page, ar.orders.detail.outstanding)).toHaveText(kd("5.500"));
    const deposit = page.getByRole("listitem").filter({ hasText: new RegExp(`^${ar.orders.payments.deposit}\\s*·\\s*${ar.statuses.method.cash}`) });
    await expect(deposit).toContainText(kd("3.000"));

    const payments = await db()<{ kind: string; amountMinor: number; isDeposit: boolean; method: string }[]>`
      select kind, amount_minor, is_deposit, method from app.payments where order_id = ${order.id}`;
    expect(payments).toEqual([{ kind: "payment", amountMinor: 3000, isDeposit: true, method: "cash" }]);
    const [o] = await db()<{ paidMinor: number; outstandingMinor: number; paymentStatus: string }[]>`
      select paid_minor, outstanding_minor, payment_status from app.orders where id = ${order.id}`;
    expect(o).toEqual({ paidMinor: 3000, outstandingMinor: 5500, paymentStatus: "partially_paid" });
  });
});

test.describe("J15 inventory", () => {
  let owner: E2EUser;
  let biz: SeededBusiness;

  test.beforeAll(async () => {
    owner = await createConfirmedUser("stock");
    biz = await seedBusiness(owner.id, { plan: "business" });
  });
  test.afterAll(async () => {
    await deleteUser(owner.id);
  });

  test("stock goes down on confirmation and comes back on cancel and return", async ({ page, signIn }, info) => {
    test.skip(info.project.name !== "desktop", DESKTOP_ONLY);
    await signIn(owner);
    const inv = ar.inventory.settings;

    // Turn tracking on for the business.
    await page.goto("/app/inventory");
    await page.getByRole("switch", { name: inv.enable }).click();
    await page.getByRole("button", { name: inv.turnOn, exact: true }).click();
    await expect(page.getByText(inv.enabledToast)).toBeVisible();
    const [settings] = await db()<{ inventoryEnabled: boolean; stockDeductOn: string }[]>`
      select inventory_enabled, stock_deduct_on from app.business_settings where business_id = ${biz.id}`;
    expect(settings).toEqual({ inventoryEnabled: true, stockDeductOn: "confirmed" });

    // A tracked product with 10 in stock.
    await page.goto("/app/products/new");
    await byId(page, "nameAr").fill("دهن عود كمبودي");
    await byId(page, "price").fill("25.000");
    await byId(page, "cost").fill("12.000");
    await page.getByRole("switch", { name: ar.products.form.trackInventory }).click();
    await byId(page, "openingStock").fill("10");
    await page.getByRole("button", { name: ar.products.form.create, exact: true }).click();
    await page.waitForURL(UUID_PATH("/app/products"));
    const productId = idFromUrl(page);
    const stockBadge = (n: number) => page.getByText(fmt(ar.products.stock.inStock, { count: n }), { exact: true }).first();
    await expect(stockBadge(10)).toBeVisible();
    const stock = async () => (await db()<{ stockQuantity: number }[]>`select stock_quantity from app.products where id = ${productId}`)[0]!.stockQuantity;
    expect(await stock()).toBe(10);

    // Confirming an order for 3 deducts them; cancelling restores them.
    const first = await createOrder(page, { lines: [{ product: "دهن عود كمبودي", quantity: 3 }], fulfillment: "pickup" });
    expect(await stock()).toBe(7);
    await cancelOrReturn(page, "cancel", "العميل ألغى");
    expect(await stock()).toBe(10);
    await page.goto(`/app/products/${productId}`);
    await expect(stockBadge(10)).toBeVisible();

    // A completed order that comes back is returned to stock too.
    const second = await createOrder(page, { lines: [{ product: "دهن عود كمبودي", quantity: 2 }], fulfillment: "pickup" });
    expect(await stock()).toBe(8);
    await page.goto(`/app/products/${productId}`);
    await expect(stockBadge(8)).toBeVisible();
    await page.goto(`/app/orders/${second.id}`);
    await changeStatus(page, "completed");
    expect(await stock()).toBe(8);
    await cancelOrReturn(page, "return");
    expect(await stock()).toBe(10);

    const moves = await db()<{ reason: string; quantityDelta: number; orderId: string | null }[]>`
      select reason, quantity_delta, order_id from app.inventory_movements where product_id = ${productId} order by created_at, id`;
    expect(moves.map((m) => [m.reason, m.quantityDelta, m.orderId])).toEqual([
      ["initial", 10, null],
      ["order_deduct", -3, first.id],
      ["order_restore", 3, first.id],
      ["order_deduct", -2, second.id],
      ["return", 2, second.id],
    ]);
  });
});

test.describe("J16 Free plan order limit", () => {
  let owner: E2EUser;
  let biz: SeededBusiness;

  test.beforeAll(async () => {
    owner = await createConfirmedUser("limit");
    biz = await seedBusiness(owner.id); // Free: 20 orders a month
    await setOrderUsage(biz.id, 19);
  });
  test.afterAll(async () => {
    await deleteUser(owner.id);
  });

  test("the 21st order of the month is refused with an upgrade path; drafts do not count", async ({ page, signIn }, info) => {
    test.skip(info.project.name !== "desktop", DESKTOP_ONLY);
    await signIn(owner);
    const line = { name: "مبخرة نحاس", unitPrice: "6.000" };

    // Order 20 of 20 is accepted.
    await createOrder(page, { lines: [line], fulfillment: "none" });
    expect(await orderUsage(biz.id)).toBe(20);

    // Order 21 is refused: nothing saved, counter unchanged, and the seller is pointed to an upgrade.
    await page.goto("/app/orders/new");
    await fillOrderForm(page, { lines: [line], fulfillment: "none" });
    await saveButton(page, "confirmed").click();
    await expect(page.getByText(ar.errors.plan_limit)).toBeVisible();
    await expect(page).toHaveURL(/\/app\/orders\/new$/);
    const upgrade = page.getByRole("link", { name: ar.common.upgrade });
    await expect(upgrade).toBeVisible();
    await expect(upgrade).toHaveAttribute("href", "/app/subscription?limit=orders");
    expect(await orderUsage(biz.id)).toBe(20);
    const count = async () => (await db()<{ n: number }[]>`select count(*)::int as n from app.orders where business_id = ${biz.id}`)[0]!.n;
    expect(await count()).toBe(1);

    // A draft is still allowed and does not use the quota ...
    await saveButton(page, "draft").click();
    await page.waitForURL(UUID_PATH("/app/orders"));
    const draftId = idFromUrl(page);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(ar.statuses.order.draft);
    expect(await orderUsage(biz.id)).toBe(20);
    expect(await count()).toBe(2);

    // ... but confirming it would, so it is refused too.
    await page.getByRole("button", { name: ar.orders.detail.next.confirmed, exact: true }).click();
    await expect(page.getByText(ar.errors.plan_limit)).toBeVisible();
    const [draft] = await db()<{ status: string }[]>`select status from app.orders where id = ${draftId}`;
    expect(draft!.status).toBe("draft");
    expect(await orderUsage(biz.id)).toBe(20);

    // The upgrade link leads to the subscription page, which explains the limit.
    await page.goto("/app/subscription?limit=orders");
    await expect(page.getByText(ar.subscription.notices.limit.orders)).toBeVisible();
  });
});
