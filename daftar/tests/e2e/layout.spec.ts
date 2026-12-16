import { expect, test } from "./support/fixtures";

// Public pages must not be wider than a phone screen: a wider page makes mobile browsers zoom the whole page out.
// (An absolutely positioned screen-reader caption once escaped the pricing table's scroll box and did exactly that.)
const PUBLIC_PAGES = ["/", "/pricing", "/features", "/about", "/faq", "/contact", "/privacy", "/terms", "/login", "/signup"];

test("public pages fit a 360px wide phone without horizontal overflow", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  for (const path of PUBLIC_PAGES) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(360);
  }
});
