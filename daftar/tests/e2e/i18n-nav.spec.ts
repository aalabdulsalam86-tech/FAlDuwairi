import { expect, test } from "./support/fixtures";
import { db } from "./support/db";
import { ar, en } from "./support/i18n";
import { createConfirmedUser, deleteUser, seedBusiness, type E2EUser } from "./support/users";

// Journeys 20 (Arabic / English switch) and 21 (bottom navigation on phones, sidebar on desktop).

let seller: E2EUser;

test.beforeAll(async () => {
  seller = await createConfirmedUser("nav");
  await seedBusiness(seller.id);
});
test.afterAll(async () => {
  await deleteUser(seller.id);
});

test("J20 switches between Arabic (RTL) and English (LTR) and remembers the choice", async ({ page, context, signIn }) => {
  await signIn(seller);
  const html = page.locator("html");
  const profileLocale = async () => (await db()<{ locale: string }[]>`select locale from app.profiles where id = ${seller.id}`)[0]!.locale;

  await page.goto("/app/orders");
  await expect(html).toHaveAttribute("lang", "ar");
  await expect(html).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("heading", { level: 1, name: ar.orders.title })).toBeVisible();

  await page.getByRole("button", { name: "Switch to English" }).click();
  await expect(html).toHaveAttribute("lang", "en");
  await expect(html).toHaveAttribute("dir", "ltr");
  await expect(page.getByRole("heading", { level: 1, name: en.orders.title })).toBeVisible();
  await expect(page.getByRole("link", { name: en.orders.newOrder }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "التبديل إلى العربية" })).toBeVisible();

  // Survives a reload and a new page, and is saved on the profile.
  await page.reload();
  await expect(html).toHaveAttribute("lang", "en");
  await page.goto("/app/customers");
  await expect(html).toHaveAttribute("dir", "ltr");
  await expect(page.getByRole("heading", { level: 1, name: en.customers.title })).toBeVisible();
  expect((await context.cookies()).find((c) => c.name === "NEXT_LOCALE")?.value).toBe("en");
  expect(await profileLocale()).toBe("en");

  // And back.
  await page.getByRole("button", { name: "التبديل إلى العربية" }).click();
  await expect(html).toHaveAttribute("lang", "ar");
  await expect(html).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("heading", { level: 1, name: ar.customers.title })).toBeVisible();
  expect(await profileLocale()).toBe("ar");
});

test("J21 bottom navigation on phones", async ({ page, signIn }, info) => {
  test.skip(info.project.name !== "mobile", "the bottom navigation only exists on small screens");
  await signIn(seller);
  const n = ar.nav;
  await page.goto("/app/dashboard");
  const bottom = page.getByRole("navigation", { name: n.mainMenu });
  await expect(bottom).toBeVisible();
  await expect(page.getByRole("complementary", { name: n.mainMenu })).toBeHidden(); // desktop sidebar
  await expect(bottom.getByRole("link", { name: n.home })).toHaveAttribute("aria-current", "page");

  await bottom.getByRole("link", { name: n.orders }).click();
  await page.waitForURL(/\/app\/orders$/);
  await expect(bottom.getByRole("link", { name: n.orders })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { level: 1, name: ar.orders.title })).toBeVisible();

  await bottom.getByRole("link", { name: n.customers }).click();
  await page.waitForURL(/\/app\/customers$/);
  await expect(page.getByRole("heading", { level: 1, name: ar.customers.title })).toBeVisible();

  // The centre button opens quick add.
  await bottom.getByRole("button", { name: n.quickAdd }).click();
  const quick = page.getByRole("dialog", { name: n.quickAdd });
  await quick.getByRole("link", { name: n.newOrder }).click();
  await page.waitForURL(/\/app\/orders\/new$/);
  await expect(page.getByRole("heading", { level: 1, name: ar.orders.form.newTitle })).toBeVisible();

  // "More" lists the rest of the app.
  await bottom.getByRole("button", { name: n.more }).click();
  const more = page.getByRole("dialog", { name: n.more });
  await more.getByRole("link", { name: n.products }).click();
  await page.waitForURL(/\/app\/products$/);
  await expect(page.getByRole("heading", { level: 1, name: ar.products.title })).toBeVisible();

  // Every tab is a comfortable tap target.
  for (const link of await bottom.getByRole("link").all()) {
    const box = await link.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
});

test("J21 desktop uses the sidebar and hides the bottom navigation", async ({ page, signIn }, info) => {
  test.skip(info.project.name !== "desktop", "desktop layout");
  await signIn(seller);
  const n = ar.nav;
  await page.goto("/app/dashboard");
  await expect(page.getByRole("navigation", { name: n.mainMenu })).toBeHidden();
  const sidebar = page.getByRole("complementary", { name: n.mainMenu });
  await expect(sidebar).toBeVisible();
  await sidebar.getByRole("link", { name: n.customers }).click();
  await page.waitForURL(/\/app\/customers$/);
  await expect(page.getByRole("heading", { level: 1, name: ar.customers.title })).toBeVisible();
});
