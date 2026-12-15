import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withSystem, withUser } from "@/server/db";
import { createOrder } from "@/server/services/orders";
import { recordPayment } from "@/server/services/payments";
import { cleanup, closeDb, createBusiness, createUser, ctxFor, expectCode } from "./helpers";

describe("database guarantees", () => {
  let ownerId: string;
  let orderId: string;
  let paymentId: string;

  beforeAll(async () => {
    const owner = await createUser("constraints");
    ownerId = owner.id;
    const businessId = await createBusiness(owner.id, { plan: "business" });
    const ctx = await ctxFor(owner.id, businessId);
    orderId = (await createOrder(ctx, { status: "confirmed", items: [{ name: "x", quantity: "1", unitPrice: "5.000" }] })).id;
    paymentId = (await recordPayment(ctx, { orderId, kind: "payment", amount: "5.000", method: "cash" })).id;
  });

  afterAll(async () => {
    await cleanup();
    await closeDb();
  });

  it("keeps the payment ledger append-only", async () => {
    await expectCode(withUser(ownerId, (tx) => tx`update app.payments set amount_minor = 1 where id = ${paymentId}`), "42501");
    await expectCode(withUser(ownerId, (tx) => tx`delete from app.payments where id = ${paymentId}`), "42501");
    await expectCode(withSystem((tx) => tx`delete from app.payments where id = ${paymentId}`), "42501");
  });

  it("keeps audit logs and status history append-only", async () => {
    await expectCode(withSystem((tx) => tx`update app.order_status_history set note = 'x' where order_id = ${orderId}`), "42501");
    await expectCode(withSystem((tx) => tx`delete from app.audit_logs where entity_id = ${orderId}`), "42501");
    const history = await withUser(ownerId, (tx) => tx`select to_status from app.order_status_history where order_id = ${orderId}`);
    expect(history.length).toBeGreaterThan(0);
  });

  it("enforces the order amount identities in the database", async () => {
    await expectCode(withSystem((tx) => tx`update app.orders set total_minor = total_minor + 1 where id = ${orderId}`), "23514");
    await expectCode(withSystem((tx) => tx`update app.orders set discount_minor = subtotal_minor + 1 where id = ${orderId}`), "23514");
  });

  it("rejects non-E.164 phone numbers and refunds without a reason", async () => {
    const [biz] = await withUser(ownerId, (tx) => tx<{ id: string }[]>`select business_id as id from app.orders where id = ${orderId}`);
    await expectCode(withUser(ownerId, (tx) => tx`insert into app.customers (business_id, name, phone) values (${biz!.id}, 'x', '12345')`), "23514");
    await expectCode(
      withUser(ownerId, (tx) => tx`insert into app.payments (business_id, order_id, kind, amount_minor, method) values (${biz!.id}, ${orderId}, 'refund', 100, 'cash')`),
      "23514",
    );
  });
});
