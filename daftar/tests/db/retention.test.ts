import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withSystem } from "@/server/db";
import { createOrder } from "@/server/services/orders";
import { recordPayment } from "@/server/services/payments";
import { issueInvoice } from "@/server/services/invoices";
import { BUSINESS_RETENTION_DAYS, runRetention } from "@/server/services/retention";
import { cleanup, closeDb, createBusiness, createUser, ctxFor } from "./helpers";

describe("retention purge of deleted businesses", () => {
  let ownerId: string;
  let oldId: string;
  let recentId: string;
  let liveId: string;

  beforeAll(async () => {
    ownerId = (await createUser("retention")).id;
    oldId = await createBusiness(ownerId, { plan: "pro", name: "قديم" });
    recentId = await createBusiness(ownerId, { plan: "pro", name: "حديث" });
    liveId = await createBusiness(ownerId, { plan: "pro", name: "فعّال" });
    // Give the business to purge real ledger rows: an order, a payment and an issued (immutable) invoice.
    const ctx = await ctxFor(ownerId, oldId);
    const { id: orderId } = await createOrder(ctx, { items: [{ name: "عطر", quantity: "1", unitPrice: "10.000" }] });
    await recordPayment(ctx, { orderId, kind: "payment", amount: "10.000", method: "cash" });
    await issueInvoice(ctx, orderId);
    await withSystem(async (tx) => {
      await tx`update app.businesses set deleted_at = now() - make_interval(days => ${BUSINESS_RETENTION_DAYS + 1}) where id = ${oldId}`;
      await tx`update app.businesses set deleted_at = now() - interval '5 days' where id = ${recentId}`;
      await tx`update app.profiles set last_business_id = ${oldId} where id = ${ownerId}`;
    });
  });

  afterAll(async () => {
    await cleanup();
    await closeDb();
  });

  it("purges only businesses deleted longer ago than the retention period, with their ledgers", async () => {
    const result = await runRetention();
    expect(result.purgedBusinesses).toBeGreaterThanOrEqual(1);
    const rows = await withSystem((tx) => tx<{ id: string }[]>`select id from app.businesses where id in (${oldId}, ${recentId}, ${liveId})`);
    expect(rows.map((r) => r.id).sort()).toEqual([recentId, liveId].sort());
    const [left] = await withSystem((tx) => tx<{ orders: number; payments: number; invoices: number }[]>`
      select (select count(*)::int from app.orders where business_id = ${oldId}) as orders,
             (select count(*)::int from app.payments where business_id = ${oldId}) as payments,
             (select count(*)::int from app.invoices where business_id = ${oldId}) as invoices`);
    expect(left).toEqual({ orders: 0, payments: 0, invoices: 0 });
    const [profile] = await withSystem((tx) => tx<{ lastBusinessId: string | null }[]>`select last_business_id from app.profiles where id = ${ownerId}`);
    expect(profile?.lastBusinessId).toBeNull();
    const [log] = await withSystem((tx) => tx<{ count: number }[]>`
      select count(*)::int as count from app.audit_logs where action = 'business.purged' and entity_id = ${oldId}`);
    expect(log?.count).toBe(1);
  });

  it("is idempotent and records each run", async () => {
    const again = await runRetention();
    const [still] = await withSystem((tx) => tx<{ count: number }[]>`select count(*)::int as count from app.businesses where id = ${recentId}`);
    expect(still?.count).toBe(1);
    expect(again.purgedBusinesses).toBe(0);
    const [run] = await withSystem((tx) => tx<{ status: string }[]>`select status from app.cron_runs where job = 'retention' order by id desc limit 1`);
    expect(run?.status).toBe("ok");
  });
});
