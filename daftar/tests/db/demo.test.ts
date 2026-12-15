import { afterAll, describe, expect, it } from "vitest";
import { withSystem, withUser } from "@/server/db";
import { createDemoBusiness, deleteDemoBusinesses, resetDemoBusiness } from "@/server/demo";
import { recomputeOrder } from "@/server/services/orders";
import { cleanup, closeDb, createBusiness, createUser } from "./helpers";

describe("demo business", () => {
  afterAll(async () => {
    await cleanup();
    await closeDb();
  });

  it("builds a consistent, separate demo business and resets it", async () => {
    const user = await createUser("demo");
    const real = await createBusiness(user.id, { plan: "starter" });
    const demo = await createDemoBusiness(user.id, "ar");

    const counts = await withUser(user.id, async (tx) => {
      const [c] = await tx<{ orders: number; customers: number; demo: boolean }[]>`
        select (select count(*)::int from app.orders where business_id = ${demo}) as orders,
               (select count(*)::int from app.customers where business_id = ${demo}) as customers,
               (select is_demo from app.businesses where id = ${demo}) as demo`;
      return c!;
    });
    expect(counts).toEqual({ orders: 250, customers: 60, demo: true });

    // Stored derived figures equal what the app recomputes from the payment ledger.
    const before = await withUser(user.id, (tx) => tx<{ id: string; outstandingMinor: number; paymentStatus: string; netSalesMinor: number }[]>`
      select id, outstanding_minor, payment_status, net_sales_minor from app.orders where business_id = ${demo} order by id`);
    await withUser(user.id, async (tx) => {
      for (const o of before) await recomputeOrder(tx, o.id);
    });
    const after = await withUser(user.id, (tx) => tx<{ id: string; outstandingMinor: number; paymentStatus: string; netSalesMinor: number }[]>`
      select id, outstanding_minor, payment_status, net_sales_minor from app.orders where business_id = ${demo} order by id`);
    expect(after).toEqual(before);

    // No demo phone number is a real (allocated) Kuwaiti number.
    const phones = await withUser(user.id, (tx) => tx<{ phone: string }[]>`select phone from app.customers where business_id = ${demo}`);
    for (const p of phones) expect(p.phone).toMatch(/^\+9653000\d{4}$/);

    const fresh = await resetDemoBusiness(user.id, "en");
    expect(fresh).not.toBe(demo);
    const remaining = await withSystem((tx) => tx<{ id: string }[]>`select id from app.businesses where owner_id = ${user.id} order by created_at`);
    expect(remaining.map((r) => r.id)).toEqual([real, fresh]); // the real business is untouched

    await deleteDemoBusinesses(user.id);
    const left = await withSystem((tx) => tx<{ id: string }[]>`select id from app.businesses where owner_id = ${user.id}`);
    expect(left.map((r) => r.id)).toEqual([real]);
  });
});
