import { DESKTOP_ONLY, expect, idFromUrl, test, UUID_PATH } from "./support/fixtures";
import { asUser, db } from "./support/db";
import { ar } from "./support/i18n";
import { createOrder } from "./support/orders";
import { seedProduct } from "./support/seed";
import { sessionCookies } from "./support/session";
import { createConfirmedUser, deleteUser, seedBusiness, type E2EUser } from "./support/users";

// Journey 18: a signed-in seller cannot open, download or read another business's records.

test.describe("J18 cross-business access", () => {
  let a: E2EUser;
  let b: E2EUser;
  let productId = "";

  test.beforeAll(async () => {
    a = await createConfirmedUser("tenant-a");
    b = await createConfirmedUser("tenant-b");
    const bizA = await seedBusiness(a.id, { name: "متجر اللؤلؤ", plan: "business" });
    await seedBusiness(b.id, { name: "متجر المرجان", plan: "business" });
    productId = await seedProduct(bizA.id, { name: "عطر سري للغاية", priceMinor: 15000, costMinor: 6000 });
  });
  test.afterAll(async () => {
    await deleteUser(a.id);
    await deleteUser(b.id);
  });

  test("seller B gets not-found for seller A's order, customer, invoice and product", async ({ page, signIn, browser, baseURL }, info) => {
    test.skip(info.project.name !== "desktop", DESKTOP_ONLY);
    // Seller A records an order for a customer and issues its invoice.
    await signIn(a);
    const order = await createOrder(page, {
      customerName: "عميلة سرية",
      customerPhone: "30001237",
      lines: [{ product: "عطر سري للغاية" }],
      fulfillment: "pickup",
    });
    await page.getByRole("button", { name: ar.invoices.order.issue, exact: true }).click();
    await page.waitForURL(UUID_PATH("/app/invoices"));
    const invoiceId = idFromUrl(page);
    const [{ customerId } = { customerId: "" }] = await db()<{ customerId: string }[]>`select customer_id from app.orders where id = ${order.id}`;
    expect(customerId).toBeTruthy();

    // Seller B, in a separate browser session.
    const ctxB = await browser.newContext({ baseURL });
    try {
      const pageB = await ctxB.newPage();
      await ctxB.addCookies(await sessionCookies(b, baseURL!));

      const urls = [
        `/app/orders/${order.id}`,
        `/app/orders/${order.id}/edit`,
        `/app/customers/${customerId}`,
        `/app/invoices/${invoiceId}`,
        `/app/products/${productId}`,
      ];
      for (const url of urls) {
        await pageB.goto(url);
        // /app streams (app/app/loading.tsx), so Next.js renders not-found after a 200 header and marks it noindex
        // (documented in node_modules/next/dist/docs/app/api-reference/file-conventions/loading.md, "Status codes").
        await expect(pageB.getByRole("heading", { name: ar.common.notFoundTitle })).toBeVisible();
        await expect(pageB.locator('meta[name="robots"][content*="noindex"]').first()).toBeAttached();
        const body = (await pageB.locator("body").innerText()).normalize();
        for (const secret of [order.number, "عميلة سرية", "عطر سري للغاية", "متجر اللؤلؤ", "30001237", "3000 1237"]) {
          expect(body, `${url} leaks ${secret}`).not.toContain(secret);
        }
      }

      // Files and exports: the invoice PDF is not served, and B's customer export only has B's customers.
      const pdf = await pageB.request.get(`/api/documents/invoice/${invoiceId}`);
      expect(pdf.status()).toBe(404);
      expect((await pdf.text()).includes("عميلة سرية")).toBe(false);
      const csv = await pageB.request.get("/app/customers/export");
      expect(csv.status()).toBe(200);
      expect(await csv.text()).not.toContain("عميلة سرية");

      // B's own lists do not show A's records either.
      await pageB.goto("/app/orders");
      await expect(pageB.getByText(order.number)).toHaveCount(0);
      await pageB.goto("/app/customers");
      await expect(pageB.getByText("عميلة سرية")).toHaveCount(0);
    } finally {
      await ctxB.close();
    }

    // Underneath the pages, row-level security hides A's rows from B entirely.
    const seen = await asUser(b.id, (tx) => tx<{ orders: number; customers: number; invoices: number; products: number }[]>`
      select (select count(*)::int from app.orders where id = ${order.id}) as orders,
             (select count(*)::int from app.customers where id = ${customerId}) as customers,
             (select count(*)::int from app.invoices where id = ${invoiceId}) as invoices,
             (select count(*)::int from app.products where id = ${productId}) as products`);
    expect(seen[0]).toEqual({ orders: 0, customers: 0, invoices: 0, products: 0 });
    // ... while A still sees them (the check above is not vacuous).
    const own = await asUser(a.id, (tx) => tx<{ n: number }[]>`select count(*)::int as n from app.orders where id = ${order.id}`);
    expect(own[0]!.n).toBe(1);

    // And A's order page still works for A.
    await page.goto(`/app/orders/${order.id}`);
    await expect(page.getByRole("main")).toContainText("عميلة سرية");
  });
});
