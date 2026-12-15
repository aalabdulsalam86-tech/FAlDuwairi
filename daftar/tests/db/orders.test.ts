import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withSystem, withUser } from "@/server/db";
import { changeOrderStatus, createOrder, getOrder, recomputeOrder, updateOrder } from "@/server/services/orders";
import { recordPayment, voidPayment } from "@/server/services/payments";
import type { BusinessContext } from "@/server/context";
import { cleanup, closeDb, createBusiness, createUser, ctxFor, expectCode } from "./helpers";

describe("orders, payments and stock against the database", () => {
  let ctx: BusinessContext;
  let ownerId: string;
  let perfumeId: string;

  beforeAll(async () => {
    const owner = await createUser("owner");
    ownerId = owner.id;
    const businessId = await createBusiness(owner.id, { plan: "business" });
    ctx = await ctxFor(owner.id, businessId);
    const [p] = await withUser(owner.id, (tx) => tx<{ id: string }[]>`
      insert into app.products (business_id, name_ar, price_minor, cost_minor, track_inventory, stock_quantity)
      values (${businessId}, 'عطر', 10000, 4000, true, 0) returning id`);
    perfumeId = p!.id;
    await withUser(owner.id, async (tx) => {
      await tx`update app.business_settings set inventory_enabled = true, stock_deduct_on = 'confirmed' where business_id = ${businessId}`;
      await tx`select app.adjust_stock(${perfumeId}, null, 10, 'initial', 'opening')`;
    });
  });

  afterAll(async () => {
    await cleanup();
  });

  it("stores the specification's acceptance figures exactly", async () => {
    const { id } = await createOrder(ctx, {
      status: "confirmed",
      customerName: "نورة",
      customerPhone: "99001122",
      items: [{ productId: perfumeId, name: "عطر", quantity: "3", unitPrice: "10.000", unitCost: "4.000" }],
      discount: "2.000",
      deliveryFee: "2.000",
      courierCost: "1.500",
      packagingCost: "1.000",
      processingFee: "0.500",
      deposit: { amount: "10.000", method: "knet" },
    });
    let o = (await getOrder(ctx, id))!;
    expect(o.subtotalMinor).toBe(30000);
    expect(o.totalMinor).toBe(30000);
    expect(o.paidMinor).toBe(10000);
    expect(o.outstandingMinor).toBe(20000);
    expect(o.paymentStatus).toBe("partially_paid");
    expect(o.cogsMinor).toBe(12000);
    expect(o.grossProfitMinor).toBe(18000);
    expect(o.directCostsMinor).toBe(3000);
    expect(o.contributionMinor).toBe(15000);
    expect(o.orderNumber).toMatch(/^DF-\d{4}-\d{4}$/);

    // Stock: confirmed order deducted 3 of 10.
    const stock = async () => (await withUser(ownerId, (tx) => tx<{ s: number }[]>`select stock_quantity as s from app.products where id = ${perfumeId}`))[0]!.s;
    expect(await stock()).toBe(7);
    // Moving through statuses never deducts twice.
    await changeOrderStatus(ctx, id, "preparing");
    await changeOrderStatus(ctx, id, "ready");
    expect(await stock()).toBe(7);

    // Collect the remainder, complete.
    await recordPayment(ctx, { orderId: id, kind: "payment", amount: "20.000", method: "cash" });
    await changeOrderStatus(ctx, id, "completed");
    o = (await getOrder(ctx, id))!;
    expect(o.paymentStatus).toBe("paid");
    expect(o.outstandingMinor).toBe(0);
    expect(o.completedAt).not.toBeNull();

    // Return + refund: stock comes back, sales allowance removes it from net sales.
    await changeOrderStatus(ctx, id, "returned");
    expect(await stock()).toBe(10);
    o = (await getOrder(ctx, id))!;
    expect(o.outstandingMinor).toBe(-30000); // money owed back to the customer
    await recordPayment(ctx, { orderId: id, kind: "refund", amount: "30.000", method: "knet", refundReason: "return" });
    o = (await getOrder(ctx, id))!;
    expect(o.paymentStatus).toBe("refunded");
    expect(o.outstandingMinor).toBe(0);
    expect(o.netSalesMinor).toBe(0);
  });

  it("restores stock when an order is cancelled and rejects refunds above what was collected", async () => {
    const { id } = await createOrder(ctx, {
      status: "confirmed",
      items: [{ productId: perfumeId, name: "عطر", quantity: "2", unitPrice: "10.000" }],
      deposit: { amount: "5.000", method: "cash" },
    });
    await expectCode(recordPayment(ctx, { orderId: id, kind: "refund", amount: "6.000", method: "cash", refundReason: "cancellation" }), "validation");
    const result = await changeOrderStatus(ctx, id, "cancelled", { reason: "test" });
    expect(result.warnings).toContain("refund_due");
    const rows = await withUser(ownerId, (tx) => tx<{ s: number }[]>`select stock_quantity as s from app.products where id = ${perfumeId}`);
    expect(rows[0]?.s).toBe(10);
  });

  it("is idempotent for repeated submissions and payments", async () => {
    const requestId = "0b6f6a54-4d0a-4f6e-9a55-2f1f3b0e9b11";
    const first = await createOrder(ctx, { clientRequestId: requestId, items: [{ name: "x", quantity: "1", unitPrice: "1.000" }] });
    const second = await createOrder(ctx, { clientRequestId: requestId, items: [{ name: "x", quantity: "1", unitPrice: "1.000" }] });
    expect(second.id).toBe(first.id);
    expect(second.duplicate).toBe(true);
    const key = "6c1e7f0c-3a7c-4c53-8f0e-6b1a2d9e4f10";
    const p1 = await recordPayment(ctx, { orderId: first.id, kind: "payment", amount: "0.500", method: "cash", idempotencyKey: key });
    const p2 = await recordPayment(ctx, { orderId: first.id, kind: "payment", amount: "0.500", method: "cash", idempotencyKey: key });
    expect(p2.id).toBe(p1.id);
    expect((await getOrder(ctx, first.id))!.paidMinor).toBe(500);
  });

  it("numbers orders without gaps or duplicates under concurrency", async () => {
    const results = await Promise.all(
      Array.from({ length: 12 }, () => createOrder(ctx, { items: [{ name: "x", quantity: "1", unitPrice: "1.000" }] })),
    );
    const seqs = results.map((r) => Number(r.orderNumber.slice(-4))).sort((a, b) => a - b);
    expect(new Set(seqs).size).toBe(12);
    expect(seqs.at(-1)! - seqs[0]!).toBe(11);
  });

  it("voids keep history and recompute balances", async () => {
    const { id } = await createOrder(ctx, { status: "confirmed", items: [{ name: "x", quantity: "1", unitPrice: "8.000" }] });
    const p = await recordPayment(ctx, { orderId: id, kind: "payment", amount: "8.000", method: "knet" });
    await voidPayment(ctx, p.id, "duplicate entry");
    const o = (await getOrder(ctx, id))!;
    expect(o.paidMinor).toBe(0);
    expect(o.payments).toHaveLength(1);
    expect(o.payments[0]!.status).toBe("voided");
  });

  it("rejects discounts above the subtotal and edits of locked orders", async () => {
    await expectCode(createOrder(ctx, { items: [{ name: "x", quantity: "1", unitPrice: "1.000" }], discount: "2.000" }), "discount_exceeds_subtotal");
    const { id } = await createOrder(ctx, { status: "confirmed", items: [{ name: "x", quantity: "1", unitPrice: "1.000" }] });
    await changeOrderStatus(ctx, id, "completed");
    await expectCode(updateOrder(ctx, id, { items: [{ name: "y", quantity: "1", unitPrice: "2.000" }] }), "invalid_state");
  });

  it("recomputing derived fields is stable", async () => {
    const { id } = await createOrder(ctx, { status: "confirmed", items: [{ name: "x", quantity: "2", unitPrice: "3.250" }], deposit: { amount: "1.000" } });
    const before = (await getOrder(ctx, id))!;
    await withUser(ownerId, (tx) => recomputeOrder(tx, id));
    const after = (await getOrder(ctx, id))!;
    expect(after.outstandingMinor).toBe(before.outstandingMinor);
    expect(after.paymentStatus).toBe(before.paymentStatus);
  });
});

describe("plan limits", () => {
  afterAll(async () => {
    await cleanup();
    await closeDb();
  });

  it("stops new orders on the Free plan at the monthly limit and leaves drafts alone", async () => {
    const owner = await createUser("free");
    const businessId = await createBusiness(owner.id); // no subscription ⇒ Free limits
    const ctx = await ctxFor(owner.id, businessId);
    expect(ctx.entitlements.limits.ordersPerMonth).toBe(20);
    const month = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuwait", year: "numeric", month: "2-digit" }).format(new Date());
    await withSystem((tx) => tx`insert into app.usage_counters (business_id, metric, period, value) values (${businessId}, 'orders', ${month}, 20)`);
    await expectCode(createOrder(ctx, { items: [{ name: "x", quantity: "1", unitPrice: "1.000" }] }), "plan_limit");
    const draft = await createOrder(ctx, { status: "draft", items: [{ name: "x", quantity: "1", unitPrice: "1.000" }] });
    expect(draft.id).toBeTruthy();
    await expectCode(changeOrderStatus(ctx, draft.id, "confirmed"), "plan_limit");
  });
});
