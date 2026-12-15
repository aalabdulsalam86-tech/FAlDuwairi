import { createHmac, randomBytes, randomUUID } from "node:crypto";
import type { APIRequestContext } from "@playwright/test";
import { DESKTOP_ONLY, expect, test } from "./support/fixtures";
import { db } from "./support/db";
import { e2eEnv } from "./support/env";
import { ar, fmt } from "./support/i18n";
import { createConfirmedUser, deleteUser, seedBusiness, type E2EUser } from "./support/users";

// Journeys 17 (sandbox upgrade through the UI) and 22 (duplicate / concurrent / forged billing webhooks).

const s = ar.subscription;

test.describe("J17 sandbox upgrade", () => {
  let owner: E2EUser;

  test.beforeAll(async () => {
    owner = await createConfirmedUser("upgrade");
    await seedBusiness(owner.id); // Free, never subscribed
  });
  test.afterAll(async () => {
    await deleteUser(owner.id);
  });

  test("a declined payment changes nothing; a paid one activates Starter", async ({ page, signIn }, info) => {
    test.skip(info.project.name !== "desktop", DESKTOP_ONLY);
    await signIn(owner);

    const chooseStarter = async () => {
      await page.goto("/app/subscription");
      await expect(page.getByText(s.current.none)).toBeVisible();
      const card = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: "المبتدئ", exact: true }) });
      await card.getByRole("button", { name: s.plans.choose, exact: true }).click();
      const dialog = page.getByRole("dialog", { name: fmt(s.checkout.title, { plan: "المبتدئ" }) });
      await expect(dialog).toContainText("4.990");
      await dialog.getByRole("button", { name: s.checkout.continue, exact: true }).click();
      await page.waitForURL(/\/billing\/sandbox\/checkout\?ref=sbx_[0-9a-f]{32}$/);
      await expect(page.getByText(s.sandbox.banner)).toBeVisible();
      return new URL(page.url()).searchParams.get("ref")!;
    };
    const subscription = async () =>
      (await db()<{ planId: string; status: string; billingInterval: string; periodDays: number }[]>`
        select plan_id, status, billing_interval,
               round(extract(epoch from current_period_end - current_period_start) / 86400)::int as period_days
        from app.subscriptions where owner_id = ${owner.id}`)[0];

    // 1. The provider declines: the plan stays Free.
    const declined = await chooseStarter();
    await page.getByRole("button", { name: s.sandbox.fail, exact: true }).click();
    await page.waitForURL(/\/app\/subscription\/return\?checkout=/);
    await expect(page.getByText(s.return.failed)).toBeVisible();
    expect(await subscription()).toBeUndefined();
    const [failed] = await db()<{ status: string }[]>`select status from app.billing_checkouts where provider_reference = ${declined}`;
    expect(failed!.status).toBe("failed");

    // 2. The provider confirms: Starter is active straight away, with one invoice and one transaction.
    const paid = await chooseStarter();
    expect(paid).not.toBe(declined);
    await page.getByRole("button", { name: s.sandbox.pay, exact: true }).click();
    await page.waitForURL(/\/app\/subscription\/return\?checkout=/);
    await expect(page.getByText(s.return.paid, { exact: true })).toBeVisible();
    const [invoice] = await db()<{ number: string; status: string; amountMinor: number; planId: string }[]>`
      select number, status, amount_minor, plan_id from app.subscription_invoices where owner_id = ${owner.id}`;
    expect(invoice).toMatchObject({ status: "paid", amountMinor: 4990, planId: "starter" });
    expect(invoice!.number).toMatch(/^DFT-\d{4}-\d+$/);
    await expect(page.getByText(fmt(s.return.paidBody, { plan: "المبتدئ", number: invoice!.number }))).toBeVisible();

    expect(await subscription()).toEqual({ planId: "starter", status: "active", billingInterval: "month", periodDays: expect.any(Number) });
    expect((await subscription())!.periodDays).toBeGreaterThanOrEqual(28);
    const transactions = await db()<{ status: string; amountMinor: number }[]>`
      select status, amount_minor from app.billing_transactions where owner_id = ${owner.id} order by created_at`;
    expect(transactions).toEqual([
      { status: "failed", amountMinor: 4990 },
      { status: "succeeded", amountMinor: 4990 },
    ]);
    const [checkout] = await db()<{ status: string }[]>`select status from app.billing_checkouts where provider_reference = ${paid}`;
    expect(checkout!.status).toBe("paid");

    // The subscription page now shows the active plan.
    await page.goto("/app/subscription");
    await expect(page.getByRole("heading", { name: s.current.title })).toBeVisible();
    const starterCard = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: "المبتدئ", exact: true }) });
    await expect(starterCard.getByText(s.plans.current, { exact: true })).toBeVisible();
    await expect(page.getByText(ar.statuses.subscription.active, { exact: true }).first()).toBeVisible();
  });
});

test.describe("J22 billing webhooks", () => {
  let owner: E2EUser;
  const eventIds: string[] = [];

  test.beforeAll(async () => {
    owner = await createConfirmedUser("webhook");
    await seedBusiness(owner.id);
  });
  test.afterAll(async () => {
    if (eventIds.length) await db()`delete from app.webhook_events where provider = 'sandbox' and event_id = any(${eventIds})`;
    await deleteUser(owner.id);
  });

  /** An open sandbox checkout, as startCheckout would leave it before the customer pays. */
  async function openCheckout(planId: "starter" | "business", amountMinor: number): Promise<{ id: string; reference: string }> {
    const reference = `sbx_${randomBytes(16).toString("hex")}`;
    const [row] = await db()<{ id: string }[]>`
      insert into app.billing_checkouts (owner_id, plan_id, billing_interval, amount_minor, discount_minor, total_minor, currency,
        provider, provider_reference, idempotency_key, status, expires_at)
      values (${owner.id}, ${planId}, 'month', ${amountMinor}, 0, ${amountMinor}, 'KWD', 'sandbox', ${reference}, ${randomUUID()},
        'open', now() + interval '1 hour')
      returning id`;
    return { id: row!.id, reference };
  }

  /** A signed delivery exactly as the sandbox provider sends it (src/server/billing/signature.ts). */
  function delivery(reference: string, amountMinor: number, opts: { eventId?: string; transactionId?: string; at?: number } = {}) {
    const eventId = opts.eventId ?? `evt_e2e_${randomUUID()}`;
    if (!eventIds.includes(eventId)) eventIds.push(eventId);
    const t = opts.at ?? Math.floor(Date.now() / 1000);
    const body = JSON.stringify({
      id: eventId,
      type: "payment.succeeded",
      created: t,
      data: { reference, transactionId: opts.transactionId ?? `txn_e2e_${randomUUID()}`, amountMinor, currency: "KWD" },
    });
    const v1 = createHmac("sha256", e2eEnv.billingWebhookSecret).update(`${t}.${body}`, "utf8").digest("hex");
    return { eventId, body, signature: `t=${t},v1=${v1}` };
  }

  const post = (request: APIRequestContext, body: string, signature?: string) =>
    request.post("/api/webhooks/billing/sandbox", {
      data: body,
      headers: { "content-type": "application/json", ...(signature ? { "x-daftar-signature": signature } : {}) },
    });

  const counts = async (checkoutId: string) => {
    const [c] = await db()<{ transactions: number; invoices: number; status: string }[]>`
      select (select count(*)::int from app.billing_transactions bt where bt.owner_id = ${owner.id} and bt.status = 'succeeded'
                and bt.raw -> 'data' ->> 'reference' = bc.provider_reference) as transactions,
             (select count(*)::int from app.subscription_invoices si where si.provider = 'sandbox'
                and si.provider_invoice_id = bc.provider_reference) as invoices,
             bc.status
      from app.billing_checkouts bc where bc.id = ${checkoutId}`;
    return c!;
  };

  test("forged, replayed, repeated and concurrent deliveries apply a payment exactly once", async ({ request }, info) => {
    test.skip(info.project.name !== "desktop", "API-only journey, run once");
    const first = await openCheckout("starter", 4990);
    const d = delivery(first.reference, 4990);

    // Forged: body changed after signing, a signature made with another secret, no signature, and an old timestamp.
    const tampered = d.body.replace('"amountMinor":4990', '"amountMinor":1');
    const wrongKey = `t=${Math.floor(Date.now() / 1000)},v1=${createHmac("sha256", "not-the-secret").update(d.body).digest("hex")}`;
    const old = delivery(first.reference, 4990, { at: Math.floor(Date.now() / 1000) - 3600 });
    for (const [body, signature] of [[tampered, d.signature], [d.body, wrongKey], [d.body, undefined], [old.body, old.signature]] as const) {
      const res = await post(request, body, signature);
      expect(res.status()).toBe(401);
      expect(await res.json()).toEqual({ received: false, error: "invalid_signature" });
    }
    const stored = await db()<{ n: number }[]>`
      select count(*)::int as n from app.webhook_events where provider = 'sandbox' and event_id = any(${[d.eventId, old.eventId]})`;
    expect(stored[0]!.n).toBe(0);
    expect(await counts(first.id)).toEqual({ transactions: 0, invoices: 0, status: "open" });

    // Genuine delivery, then the provider retries the very same delivery.
    const ok = await post(request, d.body, d.signature);
    expect(ok.status()).toBe(200);
    expect(await ok.json()).toEqual({ received: true, result: "processed" });
    const again = await post(request, d.body, d.signature);
    expect(again.status()).toBe(200);
    expect(await again.json()).toEqual({ received: true, duplicate: true });
    // A new event id for a payment already applied is acknowledged and ignored.
    const resent = delivery(first.reference, 4990);
    expect(await (await post(request, resent.body, resent.signature)).json()).toEqual({ received: true, result: "ignored" });
    expect(await counts(first.id)).toEqual({ transactions: 1, invoices: 1, status: "paid" });

    // Five copies of one delivery arriving at the same moment (a second checkout: upgrade to Business).
    const second = await openCheckout("business", 9990);
    const burst = delivery(second.reference, 9990);
    const responses = await Promise.all(Array.from({ length: 5 }, () => post(request, burst.body, burst.signature)));
    expect(responses.map((r) => r.status())).toEqual([200, 200, 200, 200, 200]);
    const bodies = await Promise.all(responses.map((r) => r.json() as Promise<{ result?: string; duplicate?: boolean }>));
    expect(bodies.filter((b) => b.result === "processed")).toHaveLength(1);
    expect(bodies.filter((b) => b.duplicate === true)).toHaveLength(4);
    expect(await counts(second.id)).toEqual({ transactions: 1, invoices: 1, status: "paid" });

    // Totals for the owner: exactly one transaction and one invoice per paid checkout, and the latest plan applies.
    const [totals] = await db()<{ transactions: number; invoices: number; events: number }[]>`
      select (select count(*)::int from app.billing_transactions where owner_id = ${owner.id}) as transactions,
             (select count(*)::int from app.subscription_invoices where owner_id = ${owner.id}) as invoices,
             (select count(*)::int from app.webhook_events where provider = 'sandbox' and event_id = any(${[d.eventId, burst.eventId]})
                and attempts = 1 and status = 'processed') as events`;
    expect(totals).toEqual({ transactions: 2, invoices: 2, events: 2 });
    const [sub] = await db()<{ planId: string; status: string }[]>`select plan_id, status from app.subscriptions where owner_id = ${owner.id}`;
    expect(sub).toEqual({ planId: "business", status: "active" });
  });
});
