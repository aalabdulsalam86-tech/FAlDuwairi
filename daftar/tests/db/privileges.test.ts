import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withSystem, withUser } from "@/server/db";
import { listOrders } from "@/server/services/orders";
import { logCommunication } from "@/server/services/messages";
import { addMember, cleanup, closeDb, createBusiness, createUser, ctxFor, expectCode, type TestUser } from "./helpers";

/**
 * Security review SR-01: app_user (every signed-in session) may only write the columns the services write.
 * Privileged columns (platform admin flag, business owner/demo flag, member permissions) are refused by the
 * database even when the row policy would allow the row.
 */
describe("column privileges for app_user", () => {
  let owner: TestUser;
  let other: TestUser;
  let business: string;

  beforeAll(async () => {
    owner = await createUser("priv-owner");
    other = await createUser("priv-other");
    business = await createBusiness(owner.id, { plan: "business" });
    await addMember(business, other.id, "sales");
  });

  afterAll(async () => {
    await cleanup();
    await closeDb();
  });

  it("refuses making yourself a platform admin", async () => {
    await expectCode(withUser(owner.id, (tx) => tx`update app.profiles set is_platform_admin = true where id = ${owner.id}`), "42501");
    await expectCode(withUser(owner.id, (tx) => tx`update app.profiles set deleted_at = null where id = ${owner.id}`), "42501");
    const fresh = crypto.randomUUID();
    await expectCode(
      withUser(fresh, (tx) => tx`insert into app.profiles (id, email, is_platform_admin) values (${fresh}, 'x@t.local', true)`),
      "42501",
    );
    const [p] = await withSystem((tx) => tx<{ isPlatformAdmin: boolean }[]>`select is_platform_admin from app.profiles where id = ${owner.id}`);
    expect(p!.isPlatformAdmin).toBe(false);
  });

  it("refuses changing a business's owner or demo flag", async () => {
    await expectCode(withUser(owner.id, (tx) => tx`update app.businesses set owner_id = ${other.id} where id = ${business}`), "42501");
    await expectCode(withUser(owner.id, (tx) => tx`update app.businesses set is_demo = true where id = ${business}`), "42501");
  });

  it("refuses granting member permissions directly", async () => {
    await expectCode(
      withUser(owner.id, (tx) => tx`update app.business_members set extra_permissions = '{billing.manage}' where user_id = ${other.id}`),
      "42501",
    );
    await expectCode(
      withUser(owner.id, (tx) => tx`insert into app.business_members (business_id, user_id, role) values (${business}, ${owner.id}, 'manager')`),
      "42501",
    );
  });

  it("still allows what the services write", async () => {
    await withUser(owner.id, (tx) => tx`update app.businesses set name = 'اسم جديد', phone = null where id = ${business}`);
    await withUser(owner.id, (tx) => tx`update app.business_members set role = 'manager' where user_id = ${other.id} and business_id = ${business}`);
    // Same statements as settings.updateProfile, switchBusinessAction and account.ensureProfile.
    await withUser(owner.id, (tx) => tx`update app.profiles set full_name = 'Owner', locale = 'en', theme = 'dark', last_business_id = ${business} where id = ${owner.id}`);
    await withUser(owner.id, (tx) => tx`insert into app.profiles (id, email, full_name, locale) values (${owner.id}, ${owner.email}, 'x', 'ar')
      on conflict (id) do update set full_name = coalesce(app.profiles.full_name, excluded.full_name)`);
    const [p] = await withSystem((tx) => tx<{ fullName: string | null }[]>`select full_name from app.profiles where id = ${owner.id}`);
    expect(p!.fullName).toBe("Owner");
  });

  it("ignores inherited object keys as an order sort (SR-07)", async () => {
    const ctx = await ctxFor(owner.id, business);
    for (const sort of ["constructor", "__proto__", "toString", "hasOwnProperty"]) {
      await expect(listOrders(ctx, { sort })).resolves.toMatchObject({ total: 0 });
    }
  });

  it("does not let a signed-in session seed defaults into another business (SR-11)", async () => {
    const stranger = await createUser("priv-stranger");
    await expectCode(withUser(stranger.id, (tx) => tx`select app.seed_business_defaults(${business})`), "42501");
  });

  it("logs only known WhatsApp templates and actions (SR-13)", async () => {
    const ctx = await ctxFor(owner.id, business);
    await expect(logCommunication(ctx, null, "x".repeat(5000), "copied")).rejects.toMatchObject({ code: "validation" });
    await expect(logCommunication(ctx, null, "invoice", "delivered" as never)).rejects.toMatchObject({ code: "validation" });
    await logCommunication(ctx, null, "invoice", "copied");
  });
});
