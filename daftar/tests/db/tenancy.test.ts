import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withUser } from "@/server/db";
import { changeOrderStatus, createOrder, getOrder, listOrders } from "@/server/services/orders";
import { recordPayment } from "@/server/services/payments";
import { addMember, cleanup, closeDb, createBusiness, createUser, ctxFor, expectCode, type TestUser } from "./helpers";

/** Cross-tenant isolation: a member of business A must never read or change business B's data. */
describe("tenant isolation", () => {
  let alice: TestUser;
  let bob: TestUser;
  let businessA: string;
  let businessB: string;
  let orderB: string;
  let customerB: string;

  beforeAll(async () => {
    alice = await createUser("alice");
    bob = await createUser("bob");
    businessA = await createBusiness(alice.id, { plan: "business" });
    businessB = await createBusiness(bob.id, { plan: "business" });
    const ctxB = await ctxFor(bob.id, businessB);
    const created = await createOrder(ctxB, {
      status: "confirmed",
      customerName: "عميل بوب",
      customerPhone: "99887766",
      items: [{ name: "عطر", quantity: "1", unitPrice: "10.000", unitCost: "4.000" }],
    });
    orderB = created.id;
    const order = await getOrder(ctxB, orderB);
    customerB = order!.customerId!;
  });

  afterAll(async () => {
    await cleanup();
    await closeDb();
  });

  it("hides other businesses' rows from direct SQL under RLS", async () => {
    const rows = await withUser(alice.id, async (tx) => ({
      orders: await tx`select id from app.orders where business_id = ${businessB}`,
      customers: await tx`select id from app.customers where business_id = ${businessB}`,
      payments: await tx`select id from app.payments where business_id = ${businessB}`,
      business: await tx`select id from app.businesses where id = ${businessB}`,
      settings: await tx`select business_id from app.business_settings where business_id = ${businessB}`,
    }));
    expect(rows.orders).toHaveLength(0);
    expect(rows.customers).toHaveLength(0);
    expect(rows.payments).toHaveLength(0);
    expect(rows.business).toHaveLength(0);
    expect(rows.settings).toHaveLength(0);
  });

  it("rejects writes into another business", async () => {
    await expectCode(
      withUser(alice.id, (tx) => tx`insert into app.customers (business_id, name) values (${businessB}, 'دخيل')`),
      "42501",
    );
    const updated = await withUser(alice.id, (tx) => tx`update app.orders set internal_notes = 'x' where id = ${orderB} returning id`);
    expect(updated).toHaveLength(0);
    await expectCode(withUser(alice.id, (tx) => tx`select app.order_stock(${orderB}, 'deduct')`), "42501");
  });

  it("services refuse cross-business identifiers", async () => {
    const ctxA = await ctxFor(alice.id, businessA);
    expect(await getOrder(ctxA, orderB)).toBeNull();
    await expectCode(changeOrderStatus(ctxA, orderB, "completed"), "not_found");
    await expectCode(recordPayment(ctxA, { orderId: orderB, kind: "payment", amount: "1.000", method: "cash" }), "not_found");
    await expectCode(createOrder(ctxA, { customerId: customerB, items: [{ name: "x", quantity: "1", unitPrice: "1.000" }] }), "not_found");
    const list = await listOrders(ctxA, { q: "عميل بوب" });
    expect(list.total).toBe(0);
  });

  it("cannot build a context for a business the user is not a member of", async () => {
    await expect(ctxFor(alice.id, businessB)).rejects.toThrow();
  });

  it("limits staff roles: preparation sees only assigned orders, sales cannot see costs", async () => {
    const prep = await createUser("prep");
    const sales = await createUser("sales");
    await addMember(businessB, prep.id, "preparation");
    await addMember(businessB, sales.id, "sales");
    const ctxPrep = await ctxFor(prep.id, businessB);
    expect(await getOrder(ctxPrep, orderB)).toBeNull();
    await withUser(bob.id, (tx) => tx`update app.orders set assigned_to = ${prep.id} where id = ${orderB}`);
    const assigned = await getOrder(ctxPrep, orderB);
    expect(assigned?.id).toBe(orderB);
    expect(assigned?.totalMinor).toBe(0); // money hidden from preparation staff
    const ctxSales = await ctxFor(sales.id, businessB);
    const seenBySales = await getOrder(ctxSales, orderB);
    expect(seenBySales?.totalMinor).toBe(10000);
    expect(seenBySales?.items[0]?.unitCostMinor).toBeNull();
    expect(seenBySales?.cogsMinor).toBe(0);
    // Preparation staff may move fulfilment forward but not cancel.
    await expectCode(changeOrderStatus(ctxPrep, orderB, "cancelled"), "forbidden");
    await changeOrderStatus(ctxPrep, orderB, "preparing");
  });

  it("makes a suspended business read-only", async () => {
    const owner = await createUser("suspended");
    const biz = await createBusiness(owner.id, { plan: "business" });
    const ctx = await ctxFor(owner.id, biz);
    const { id } = await createOrder(ctx, { items: [{ name: "x", quantity: "1", unitPrice: "1.000" }] });
    const { withSystem } = await import("@/server/db");
    await withSystem((tx) => tx`update app.businesses set status = 'suspended' where id = ${biz}`);
    const suspended = await ctxFor(owner.id, biz);
    expect(suspended.permissions.has("orders.write")).toBe(false);
    expect(suspended.permissions.has("orders.read")).toBe(true);
    await expectCode(createOrder(suspended, { items: [{ name: "x", quantity: "1", unitPrice: "1.000" }] }), "forbidden");
    expect((await getOrder(suspended, id))?.id).toBe(id);
    const rows = await withUser(owner.id, (tx) => tx`update app.orders set internal_notes = 'x' where id = ${id} returning id`);
    expect(rows).toHaveLength(0);
  });
});
