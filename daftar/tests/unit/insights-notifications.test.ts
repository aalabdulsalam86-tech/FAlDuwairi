import { describe, expect, it } from "vitest";
import { effectivePermissions, inQuietHours, renderTemplate, safeLink } from "@/server/services/notifications";

describe("notification links", () => {
  it("follows only same-site paths", () => {
    expect(safeLink("/app/orders?attention=overdue")).toBe("/app/orders?attention=overdue");
    expect(safeLink("/app/orders/0b6f2c4e-1111-4222-8333-944455556666")).toBe("/app/orders/0b6f2c4e-1111-4222-8333-944455556666");
    expect(safeLink("https://evil.example")).toBeNull();
    expect(safeLink("//evil.example/app")).toBeNull();
    expect(safeLink("javascript:alert(1)")).toBeNull();
    expect(safeLink("/app/<script>")).toBeNull();
    expect(safeLink(null)).toBeNull();
  });
});

describe("quiet hours", () => {
  it("is off without a window", () => {
    expect(inQuietHours("03:00", null, null)).toBe(false);
    expect(inQuietHours("03:00", "22:00", "22:00")).toBe(false);
  });
  it("handles a same-day window", () => {
    expect(inQuietHours("13:59", "14:00", "16:00")).toBe(false);
    expect(inQuietHours("14:00", "14:00", "16:00")).toBe(true);
    expect(inQuietHours("16:00", "14:00", "16:00")).toBe(false);
  });
  it("wraps past midnight", () => {
    expect(inQuietHours("23:30", "22:00", "08:00")).toBe(true);
    expect(inQuietHours("07:59", "22:00", "08:00")).toBe(true);
    expect(inQuietHours("08:00", "22:00", "08:00")).toBe(false);
    expect(inQuietHours("12:00", "22:00", "08:00")).toBe(false);
  });
});

describe("recipient permissions", () => {
  it("applies extra and revoked permissions", () => {
    const p = effectivePermissions(["orders.read", "payments.read"], ["inventory.read"], ["payments.read"], false);
    expect([...p].sort()).toEqual(["inventory.read", "orders.read"]);
  });
  it("keeps only read access for a suspended business", () => {
    const p = effectivePermissions(["orders.read", "orders.write", "orders.read_assigned"], [], [], true);
    expect([...p].sort()).toEqual(["orders.read", "orders.read_assigned"]);
  });
});

describe("notification templates", () => {
  it("renders both languages with plurals", () => {
    const one = renderTemplate("due_tomorrow", { ar: { count: 1, date: "17 ديسمبر" }, en: { count: 1, date: "17 Dec" } });
    expect(one.title_en).toBe("1 order due tomorrow");
    expect(one.title_ar).toContain("طلب واحد");
    const many = renderTemplate("due_tomorrow", { ar: { count: 5, date: "17 ديسمبر" }, en: { count: 5, date: "17 Dec" } });
    expect(many.title_en).toBe("5 orders due tomorrow");
    expect(many.body_en).toContain("17 Dec");
    expect(many.title_ar).toContain("5");
  });
  it("cites the order, customer and amount for unpaid orders", () => {
    const r = renderTemplate("unpaid", {
      ar: { number: "R-1042", customer: "نورة", amount: "12.500 د.ك", days: 4 },
      en: { number: "R-1042", customer: "Noura", amount: "KWD 12.500", days: 4 },
    });
    expect(r.title_en).toContain("R-1042");
    expect(r.body_en).toContain("Noura");
    expect(r.body_en).toContain("KWD 12.500");
    expect(r.body_ar).toContain("12.500");
  });
});
