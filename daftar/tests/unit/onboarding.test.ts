import { describe, expect, it } from "vitest";
import {
  blankOnboarding,
  countryDefaults,
  isValidSlug,
  normalizeInstagram,
  onboardingSchema,
  slugify,
  stepOfField,
  suggestOrderPrefix,
  type OnboardingValues,
} from "@/lib/validation/onboarding";

const issues = (r: { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } }) =>
  Object.fromEntries((r.error?.issues ?? []).map((i) => [i.path.join("."), i.message]));

function values(patch: Partial<OnboardingValues> = {}): OnboardingValues {
  return { ...blankOnboarding(), name: "Rose Desserts", slug: "rose-desserts", category: "desserts", orderPrefix: "RD", ...patch };
}

describe("slugs", () => {
  it("transliterates Arabic and cleans English names", () => {
    expect(slugify("Rose Desserts!")).toBe("rose-desserts");
    expect(slugify("حلويات روز")).toBe("hlwyat-rwz");
    expect(slugify("  Café  ٣ ")).toBe("cafe-3");
    expect(slugify("✨")).toBe("");
    expect(slugify("ab")).toBe("");
    expect(slugify("x".repeat(60))).toHaveLength(40);
  });

  it("validates like the database constraint and blocks reserved names", () => {
    expect(isValidSlug("rose-desserts")).toBe(true);
    expect(isValidSlug("ab")).toBe(false);
    expect(isValidSlug("-rose")).toBe(false);
    expect(isValidSlug("rose-")).toBe(false);
    expect(isValidSlug("Rose")).toBe(false);
    expect(isValidSlug("rose--desserts")).toBe(false);
    expect(isValidSlug("admin")).toBe(false);
    expect(isValidSlug("a".repeat(41))).toBe(false);
  });

  it("suggests an order prefix", () => {
    expect(suggestOrderPrefix("rose-desserts")).toBe("RD");
    expect(suggestOrderPrefix("hlwyat")).toBe("HL");
    expect(suggestOrderPrefix("")).toBe("DF");
  });
});

describe("helpers", () => {
  it("normalises Instagram handles and links", () => {
    expect(normalizeInstagram("@rose.kw")).toBe("rose.kw");
    expect(normalizeInstagram("https://www.instagram.com/rose.kw/?igsh=abc")).toBe("rose.kw");
    expect(normalizeInstagram("instagram.com/rose_kw")).toBe("rose_kw");
    expect(normalizeInstagram(" ")).toBeNull();
  });

  it("knows GCC defaults and which step owns a field", () => {
    expect(countryDefaults("SA")).toEqual({ currency: "SAR", timezone: "Asia/Riyadh" });
    expect(countryDefaults("XX")).toEqual({ currency: "KWD", timezone: "Asia/Kuwait" });
    expect(stepOfField("slug")).toBe(1);
    expect(stepOfField("zones.hawalli")).toBe(6);
    expect(stepOfField("product.price")).toBe(7);
  });
});

describe("onboardingSchema", () => {
  it("accepts a minimal business and skips empty optional parts", () => {
    const r = onboardingSchema.safeParse(values({ product: { name: "", price: "", cost: "" } }));
    expect(r.success).toBe(true);
    expect(r.data).toMatchObject({ phone: null, instagram: null, zones: [], slots: [], product: null });
  });

  it("parses fees and prices in minor units (KWD has 3 decimals)", () => {
    const r = onboardingSchema.safeParse(
      values({
        phone: "5000 1234",
        instagram: "@rose.kw",
        zones: { ...blankOnboarding().zones, capital: "1.5", hawalli: "٢" },
        slots: ["10:00-12:00", "10:00-12:00", "18:00-21:00"],
        product: { name: "Cake", price: "12.250", cost: "" },
      }),
    );
    expect(r.success).toBe(true);
    expect(r.data?.phone).toBe("+96550001234");
    expect(r.data?.instagram).toBe("rose.kw");
    expect(r.data?.zones).toEqual([
      { governorate: "capital", feeMinor: 1500 },
      { governorate: "hawalli", feeMinor: 2000 },
    ]);
    expect(r.data?.slots).toEqual(["10:00-12:00", "18:00-21:00"]);
    expect(r.data?.product).toEqual({ name: "Cake", priceMinor: 12250, costMinor: null });
  });

  it("uses 2 decimals for SAR and ignores Kuwait zones elsewhere", () => {
    const r = onboardingSchema.safeParse(
      values({ country: "SA", currency: "SAR", timezone: "Asia/Riyadh", zones: { ...blankOnboarding().zones, capital: "5" }, product: { name: "Oud", price: "99.5", cost: "40" } }),
    );
    expect(r.success).toBe(true);
    expect(r.data?.zones).toEqual([]);
    expect(r.data?.product).toEqual({ name: "Oud", priceMinor: 9950, costMinor: 4000 });
  });

  it("returns field keys for wrong input", () => {
    expect(issues(onboardingSchema.safeParse(values({ name: "", slug: "Bad Slug", category: "" })))).toMatchObject({
      name: "requiredField",
      slug: "slugFormat",
      category: "requiredField",
    });
    expect(issues(onboardingSchema.safeParse(values({ slug: "admin" })))).toMatchObject({ slug: "slugReserved" });
    expect(issues(onboardingSchema.safeParse(values({ orderPrefix: "R-D" })))).toMatchObject({ orderPrefix: "orderPrefixFormat" });
    expect(issues(onboardingSchema.safeParse(values({ instagram: "not a handle!" })))).toMatchObject({ instagram: "instagramFormat" });
    expect(issues(onboardingSchema.safeParse(values({ slots: Array.from({ length: 13 }, (_, i) => `slot ${i}`) })))).toMatchObject({
      slots: "tooManySlots",
    });
    expect(issues(onboardingSchema.safeParse(values({ phone: "12" })))).toMatchObject({ phone: "invalidPhone" });
    expect(issues(onboardingSchema.safeParse(values({ zones: { ...blankOnboarding().zones, jahra: "abc" } })))).toMatchObject({
      "zones.jahra": "invalidAmount",
    });
    expect(issues(onboardingSchema.safeParse(values({ product: { name: "", price: "3", cost: "x" } })))).toMatchObject({
      "product.name": "requiredField",
      "product.cost": "invalidAmount",
    });
    expect(issues(onboardingSchema.safeParse(values({ product: { name: "Cake", price: "", cost: "" } })))).toMatchObject({
      "product.price": "requiredField",
    });
  });
});
