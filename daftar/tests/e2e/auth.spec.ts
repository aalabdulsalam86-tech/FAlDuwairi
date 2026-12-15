import { randomUUID } from "node:crypto";
import { DESKTOP_ONLY, expect, test } from "./support/fixtures";
import { db } from "./support/db";
import { ar, fmt } from "./support/i18n";
import { linkFrom, waitForEmail } from "./support/mailpit";
import { forgetSession } from "./support/session";
import { createConfirmedUser, deleteUser, seedBusiness, TEST_PASSWORD, uniqueEmail, userIdByEmail, type E2EUser } from "./support/users";

// Journeys 1 (sign-up with email confirmation) and 2 (onboarding wizard), plus sign-in through the real form.
// These are the only specs that sign in through the UI (the app rate-limits sign-in per IP).

test.describe("J1–J2 sign-up and onboarding", () => {
  test.describe.configure({ mode: "serial" });
  const email = uniqueEmail("signup");
  let user: E2EUser | null = null;

  test.afterAll(async () => {
    const id = user?.id ?? (await userIdByEmail(email));
    if (id) await deleteUser(id);
  });
  test.beforeEach(async ({}, info) => {
    test.skip(info.project.name !== "desktop", DESKTOP_ONLY);
  });

  test("J1 registers, receives the confirmation email and confirms the address", async ({ page }) => {
    const r = ar.auth.register;
    await page.goto("/register");
    await expect(page.getByRole("heading", { level: 1, name: r.title })).toBeVisible();
    await page.locator("#register-fullName").fill("ريم الاختبار");
    await page.locator("#register-email").fill(email);
    await page.locator("#register-password").fill(TEST_PASSWORD);
    await page.locator("#register-acceptTerms").check();
    await page.getByRole("button", { name: r.submit, exact: true }).click();

    await page.waitForURL(/\/verify-email/);
    await expect(page.getByRole("heading", { name: ar.auth.verify.title })).toBeVisible();
    await expect(page.getByText(email)).toBeVisible();
    const [pending] = await db()<{ id: string; confirmed: boolean }[]>`
      select id, email_confirmed_at is not null as confirmed from auth.users where email = ${email}`;
    expect(pending).toMatchObject({ confirmed: false });

    // The local stack's site_url is http://localhost:3000: keep the token from the link, open it on this server.
    const mail = await waitForEmail(email, { subject: /Daftar|دفتر/ });
    const link = new URL(linkFrom(mail, /\/auth\/confirm\?/));
    const tokenHash = link.searchParams.get("token_hash");
    const type = link.searchParams.get("type");
    expect(tokenHash).toBeTruthy();
    expect(type).toBe("signup");
    await page.goto(`/auth/confirm?token_hash=${encodeURIComponent(tokenHash!)}&type=${type}`);

    await page.waitForURL(/\/onboarding$/);
    await expect(page.locator("#onb-step-title")).toHaveText(ar.onboarding.steps.business);
    const [confirmed] = await db()<{ confirmed: boolean; fullName: string | null }[]>`
      select u.email_confirmed_at is not null as confirmed, p.full_name
      from auth.users u join app.profiles p on p.id = u.id where u.email = ${email}`;
    expect(confirmed).toEqual({ confirmed: true, fullName: "ريم الاختبار" });
    user = { id: pending!.id, email, password: TEST_PASSWORD };
  });

  test("J2 completes the 7-step onboarding and starts the Business trial", async ({ page, signIn }) => {
    test.skip(!user, "needs the account from J1");
    await signIn(user!);
    const o = ar.onboarding;
    const title = page.locator("#onb-step-title");
    const next = () => page.getByRole("button", { name: o.nav.next, exact: true }).click();
    const slug = `e2e-reem-${randomUUID().slice(0, 8)}`;

    await page.goto("/onboarding");
    await expect(page.getByText(fmt(o.progress, { step: 1, total: 7 }))).toBeVisible();
    await page.locator("#onb-name").fill("عطور الريم");
    await page.locator("#onb-slug").fill(slug);
    await expect(page.getByText(o.fields.slugAvailable, { exact: true })).toBeVisible();
    await next();

    await expect(title).toHaveText(o.steps.category);
    await page.getByText(ar.statuses.category.perfume, { exact: true }).click();
    await next();

    await expect(title).toHaveText(o.steps.channels);
    await page.getByText(ar.statuses.channel.instagram, { exact: true }).click();
    await next();

    await expect(title).toHaveText(o.steps.region);
    await expect(page.locator("#onb-country")).toHaveValue("KW");
    await expect(page.locator("#onb-currency")).toHaveValue("KWD");
    await expect(page.locator("#onb-timezone")).toHaveValue("Asia/Kuwait");
    await page.locator("#onb-orderPrefix").fill("RM");
    await next();

    await expect(title).toHaveText(o.steps.contact);
    await page.locator("#onb-phone").fill("30001238");
    await page.locator("#onb-instagram").fill("reem.perfumes");
    await next();

    await expect(title).toHaveText(o.steps.delivery);
    await page.getByLabel(fmt(o.fields.zoneFee, { governorate: ar.statuses.governorate.capital })).fill("1.500");
    await next();

    await expect(title).toHaveText(o.steps.product);
    await expect(page.getByText(fmt(o.progress, { step: 7, total: 7 }))).toBeVisible();
    await page.locator("#onb-product-name").fill("مسك الطهارة");
    await page.locator("#onb-product-price").fill("3.500");
    await page.locator("#onb-product-cost").fill("1.200");
    await page.getByRole("button", { name: o.nav.finish, exact: true }).click();

    await page.waitForURL(/\/app\/dashboard$/);
    await expect(page.getByText(o.done.toast)).toBeVisible();
    await expect(page.getByText(fmt(o.done.trialStarted, { days: 14 }))).toBeVisible();

    const [biz] = await db()<Record<string, unknown>[]>`
      select id, name, slug, category, country, currency, timezone, sales_channels, phone, instagram, order_prefix,
             onboarding_completed_at is not null as onboarded
      from app.businesses where owner_id = ${user!.id}`;
    expect(biz).toMatchObject({
      name: "عطور الريم",
      slug,
      category: "perfume",
      country: "KW",
      currency: "KWD",
      timezone: "Asia/Kuwait",
      salesChannels: ["instagram"],
      phone: "+96530001238",
      orderPrefix: "RM",
      onboarded: true,
    });
    expect(String(biz!.instagram)).toContain("reem.perfumes");
    const [sub] = await db()<{ planId: string; status: string; trialDays: number }[]>`
      select plan_id, status, round(extract(epoch from trial_ends_at - current_period_start) / 86400)::int as trial_days
      from app.subscriptions where owner_id = ${user!.id}`;
    expect(sub).toEqual({ planId: "business", status: "trialing", trialDays: 14 });
    const products = await db()<{ nameAr: string; priceMinor: number; costMinor: number }[]>`
      select name_ar, price_minor, cost_minor from app.products where business_id = ${biz!.id as string}`;
    expect(products).toEqual([{ nameAr: "مسك الطهارة", priceMinor: 3500, costMinor: 1200 }]);
    const zones = await db()<{ governorate: string; feeMinor: number }[]>`
      select governorate, fee_minor from app.delivery_zones where business_id = ${biz!.id as string}`;
    expect(zones).toEqual([{ governorate: "capital", feeMinor: 1500 }]);
  });
});

test.describe("sign-in form", () => {
  let seller: E2EUser;

  test.beforeAll(async () => {
    seller = await createConfirmedUser("login");
    await seedBusiness(seller.id);
  });
  test.afterAll(async () => {
    forgetSession(seller.id);
    await deleteUser(seller.id);
  });

  test("a wrong password is refused with a clear message", async ({ page }) => {
    const l = ar.auth.login;
    await page.goto("/login");
    await page.locator("#login-email").fill(seller.email);
    await page.locator("#login-password").fill("not-the-password-2026");
    await page.getByRole("button", { name: l.submit, exact: true }).click();
    await expect(page.getByText(ar.auth.errors.invalid_credentials)).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
    const cookies = await page.context().cookies();
    expect(cookies.some((c) => c.name.includes("auth-token"))).toBe(false);
  });

  test("a signed-out visit goes to sign-in, then back to the page; signing out ends the session", async ({ page }) => {
    await page.goto("/app/orders");
    await page.waitForURL(/\/login\?next=%2Fapp%2Forders$/);
    await page.locator("#login-email").fill(seller.email);
    await page.locator("#login-password").fill(seller.password);
    await page.getByRole("button", { name: ar.auth.login.submit, exact: true }).click();
    await page.waitForURL(/\/app\/orders$/);
    await expect(page.getByRole("heading", { level: 1, name: ar.orders.title })).toBeVisible();

    await page.getByRole("button", { name: ar.nav.profile, exact: true }).click();
    await page.getByRole("menuitem", { name: ar.nav.signOut }).click();
    await page.waitForURL(/\/login$/);
    await page.goto("/app/dashboard");
    await page.waitForURL(/\/login\?next=/);
  });
});
