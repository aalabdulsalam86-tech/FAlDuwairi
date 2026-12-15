import { describe, expect, it } from "vitest";
import ar from "@messages/ar";
import en from "@messages/en";
import {
  announcementSchema,
  compPlanSchema,
  couponSchema,
  disableUserSchema,
  extendTrialSchema,
  kuwaitDayEnd,
  kuwaitDayStart,
  staffReplySchema,
  suspendBusinessSchema,
} from "@/lib/validation/admin";

const ID = "5b0c3c1e-8a52-4d5f-9a39-0f6d7d2b1a11";
const REASON = "Requested by the owner over email";

function firstMessage(result: { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } }, field: string) {
  return result.error?.issues.find((i) => i.path[0] === field)?.message;
}

/** Field error keys resolve against errors.json first, then admin.json (see use-admin-errors.ts). */
function resolves(key: string): boolean {
  const lookup = (root: unknown) => key.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], root);
  return [ar.errors, ar.admin, en.errors, en.admin].filter((root) => typeof lookup(root) === "string").length >= 2;
}

describe("admin reasons", () => {
  it("every admin change needs a clear reason", () => {
    expect(suspendBusinessSchema.safeParse({ businessId: ID, suspend: true, reason: REASON }).success).toBe(true);
    const short = suspendBusinessSchema.safeParse({ businessId: ID, suspend: true, reason: "spam" });
    expect(firstMessage(short, "reason")).toBe("form.reasonShort");
    const empty = disableUserSchema.safeParse({ userId: ID, disable: true, reason: "   " });
    expect(firstMessage(empty, "reason")).toBe("requiredField");
    expect(firstMessage(disableUserSchema.safeParse({ userId: ID, disable: true, reason: "x".repeat(501) }), "reason")).toBe("tooLong");
    expect(disableUserSchema.safeParse({ userId: "not-a-uuid", disable: true, reason: REASON }).success).toBe(false);
  });

  it("limits trial extensions and complimentary plans to whole days in range", () => {
    expect(extendTrialSchema.parse({ subscriptionId: ID, days: "14", reason: REASON }).days).toBe(14);
    expect(firstMessage(extendTrialSchema.safeParse({ subscriptionId: ID, days: "91", reason: REASON }), "days")).toBe("form.outOfRange");
    expect(firstMessage(extendTrialSchema.safeParse({ subscriptionId: ID, days: "2.5", reason: REASON }), "days")).toBe("form.wholeNumber");
    expect(firstMessage(extendTrialSchema.safeParse({ subscriptionId: ID, days: "abc", reason: REASON }), "days")).toBe("form.wholeNumber");
    expect(compPlanSchema.safeParse({ ownerId: ID, planId: "pro", days: 30, reason: REASON }).success).toBe(true);
    expect(compPlanSchema.safeParse({ ownerId: ID, planId: "free", days: 30, reason: REASON }).success).toBe(false);
    expect(firstMessage(compPlanSchema.safeParse({ ownerId: ID, planId: "pro", days: 0, reason: REASON }), "days")).toBe("form.outOfRange");
  });
});

describe("coupon form", () => {
  const base = {
    code: "ramadan26",
    kind: "percent",
    percentOff: "20",
    amountOff: "",
    duration: "once",
    durationMonths: "",
    plans: [],
    validFrom: "",
    validUntil: "",
    maxRedemptions: "",
    isActive: true,
  };

  it("accepts a percentage coupon and uppercases the code", () => {
    const r = couponSchema.parse(base);
    expect(r.code).toBe("RAMADAN26");
    expect(r.percentOff).toBe(20);
    expect(r.maxRedemptions).toBeNull();
    expect(r.validFrom).toBeNull();
  });

  it("stores fixed amounts in minor units", () => {
    const r = couponSchema.parse({ ...base, kind: "amount", percentOff: "", amountOff: "1.500" });
    expect(r.amountOff).toBe(1500);
  });

  it("explains each invalid field", () => {
    expect(firstMessage(couponSchema.safeParse({ ...base, code: "a b" }), "code")).toBe("form.couponCode");
    expect(firstMessage(couponSchema.safeParse({ ...base, percentOff: "" }), "percentOff")).toBe("requiredField");
    expect(firstMessage(couponSchema.safeParse({ ...base, percentOff: "120" }), "percentOff")).toBe("form.outOfRange");
    expect(firstMessage(couponSchema.safeParse({ ...base, kind: "amount", percentOff: "", amountOff: "0" }), "amountOff")).toBe("positiveNumber");
    expect(firstMessage(couponSchema.safeParse({ ...base, duration: "repeating" }), "durationMonths")).toBe("requiredField");
    expect(firstMessage(couponSchema.safeParse({ ...base, validFrom: "2026-12-20", validUntil: "2026-12-10" }), "validUntil")).toBe("form.dateOrder");
    expect(firstMessage(couponSchema.safeParse({ ...base, validFrom: "2026-13-40" }), "validFrom")).toBe("invalidDate");
    expect(couponSchema.safeParse({ ...base, plans: ["free"] }).success).toBe(false);
  });
});

describe("announcements and staff replies", () => {
  const ann = { titleAr: "صيانة", titleEn: "Maintenance", bodyAr: "صيانة قصيرة الليلة.", bodyEn: "Short maintenance tonight.", level: "info", startsOn: "", endsOn: "" };
  it("needs both languages and a sensible date window", () => {
    expect(announcementSchema.safeParse(ann).success).toBe(true);
    expect(firstMessage(announcementSchema.safeParse({ ...ann, titleEn: " " }), "titleEn")).toBe("requiredField");
    expect(firstMessage(announcementSchema.safeParse({ ...ann, startsOn: "2026-12-20", endsOn: "2026-12-01" }), "endsOn")).toBe("form.dateOrder");
    expect(announcementSchema.safeParse({ ...ann, level: "urgent" }).success).toBe(false);
  });
  it("defaults a staff reply to waiting for the customer", () => {
    expect(staffReplySchema.parse({ body: "Thanks, fixed now." }).status).toBe("pending");
    expect(staffReplySchema.safeParse({ body: "" }).success).toBe(false);
  });
});

describe("Kuwait day boundaries for audit filters", () => {
  it("uses UTC+3 midnight to midnight", () => {
    expect(kuwaitDayStart("2026-12-15").toISOString()).toBe("2026-12-14T21:00:00.000Z");
    expect(kuwaitDayEnd("2026-12-15").toISOString()).toBe("2026-12-15T21:00:00.000Z");
  });
});

describe("admin error keys have text in both languages", () => {
  it.each(["form.reasonShort", "form.wholeNumber", "form.outOfRange", "form.couponCode", "form.dateOrder", "requiredField", "tooLong", "invalidDate", "positiveNumber"])(
    "%s",
    (key) => expect(resolves(key)).toBe(true),
  );
  it.each(["mfa_required", "self", "admin_target", "auth_admin_unavailable", "not_trial", "has_current", "coupon_used"])("errors.%s", (reason) => {
    expect(typeof (ar.admin.errors as Record<string, string>)[reason]).toBe("string");
    expect(typeof (en.admin.errors as Record<string, string>)[reason]).toBe("string");
  });
});
