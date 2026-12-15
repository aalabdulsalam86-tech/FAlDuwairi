import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "./support/fixtures";
import { seedProduct } from "./support/seed";
import { createConfirmedUser, deleteUser, seedBusiness, type E2EUser } from "./support/users";

// Accessibility smoke test (WCAG 2.x A/AA rules in axe-core): no serious or critical violations on key pages,
// on both the phone and the desktop layout.

let seller: E2EUser;

test.beforeAll(async () => {
  seller = await createConfirmedUser("a11y");
  const biz = await seedBusiness(seller.id, { plan: "business" });
  await seedProduct(biz.id, { name: "عود كمبودي", priceMinor: 12000, costMinor: 5000 });
});
test.afterAll(async () => {
  await deleteUser(seller.id);
});

async function seriousViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  return results.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => ({ rule: v.id, impact: v.impact, help: v.help, targets: v.nodes.slice(0, 5).map((n) => n.target.join(" ")) }));
}

for (const [name, path] of [
  ["landing page", "/"],
  ["sign-in page", "/login"],
] as const) {
  test(`${name} has no serious accessibility violations`, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator("main").first()).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
  });
}

for (const [name, path, heading] of [
  ["dashboard", "/app/dashboard", null],
  ["new order form", "/app/orders/new", "طلب جديد"],
] as const) {
  test(`${name} has no serious accessibility violations`, async ({ page, signIn }) => {
    await signIn(seller);
    await page.goto(path);
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    if (heading) await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    else await expect(page.getByRole("main")).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(await seriousViolations(page)).toEqual([]);
  });
}
