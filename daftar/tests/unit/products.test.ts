import { describe, expect, it } from "vitest";
import { parseMoney } from "@/lib/money";
import {
  adjustStockSchema,
  detectImageType,
  IMAGE_MAX_BYTES,
  imageProblem,
  productInputSchema,
  stockDelta,
  variantInputSchema,
} from "@/lib/validation/product";
import { parsePercentToBasisPoints, roundUpToStep, stepMinor, suggestPrice, totalUnitCost } from "@/app/app/products/_lib/pricing";

const kd = (s: string) => parseMoney(s, "KWD")!;
const UUID = "3f1d3c8e-9a51-4f7e-8a8e-2b7b3c4d5e6f";

describe("price calculator", () => {
  it("parses percentages to basis points without floats", () => {
    expect(parsePercentToBasisPoints("35")).toBe(3500);
    expect(parsePercentToBasisPoints("35.5")).toBe(3550);
    expect(parsePercentToBasisPoints("35.25%")).toBe(3525);
    expect(parsePercentToBasisPoints("٣٥٫٥")).toBe(3550);
    expect(parsePercentToBasisPoints("0")).toBe(0);
    expect(parsePercentToBasisPoints("")).toBeNull();
    expect(parsePercentToBasisPoints("-5")).toBeNull();
    expect(parsePercentToBasisPoints("1.234")).toBeNull();
    expect(parsePercentToBasisPoints("abc")).toBeNull();
  });

  it("converts rounding steps to the currency's minor units", () => {
    expect(stepMinor(250, "KWD")).toBe(250);
    expect(stepMinor(500, "KWD")).toBe(500);
    expect(stepMinor(1000, "KWD")).toBe(1000);
    expect(stepMinor(250, "SAR")).toBe(25);
    expect(stepMinor(1000, "AED")).toBe(100);
  });

  it("rounds up to a step, never down", () => {
    expect(roundUpToStep(kd("10.435"), 250)).toBe(kd("10.500"));
    expect(roundUpToStep(kd("10.500"), 250)).toBe(kd("10.500"));
    expect(roundUpToStep(kd("10.501"), 500)).toBe(kd("11.000"));
    expect(roundUpToStep(kd("10.001"), 1000)).toBe(kd("11.000"));
    expect(roundUpToStep(kd("10.123"), 0)).toBe(kd("10.123"));
    expect(roundUpToStep(kd("10.123"), 1)).toBe(kd("10.123"));
    expect(() => roundUpToStep(-1, 250)).toThrow(RangeError);
  });

  it("adds packaging to the unit cost but keeps unknown cost unknown", () => {
    expect(totalUnitCost(kd("6.000"), kd("0.500"))).toBe(kd("6.500"));
    expect(totalUnitCost(kd("6.000"), null)).toBe(kd("6.000"));
    expect(totalUnitCost(null, kd("0.500"))).toBeNull();
  });

  it("suggests a price for a target margin (profit ÷ price)", () => {
    const r = suggestPrice({ unitCostMinor: kd("6.000"), packagingMinor: null, mode: "margin", percent: "40", roundingStepMinor: 0 });
    expect(r).toMatchObject({ ok: true, priceMinor: kd("10.000"), profitMinor: kd("4.000") });
    if (r.ok) expect(r.economics).toEqual({ grossProfitMinor: kd("4.000"), marginPercent: 40, markupPercent: 66.7 });
  });

  it("rounds a margin price up to the fils so the margin is met", () => {
    // 5.500 / 0.65 = 8.4615… → 8.462
    const r = suggestPrice({ unitCostMinor: kd("5.000"), packagingMinor: kd("0.500"), mode: "margin", percent: "35", roundingStepMinor: 0 });
    expect(r.ok && r.priceMinor).toBe(kd("8.462"));
    if (r.ok) expect(r.economics.marginPercent).toBeGreaterThanOrEqual(35);
  });

  it("suggests a price for a target markup (profit ÷ cost), rounding up", () => {
    const r = suggestPrice({ unitCostMinor: kd("6.000"), packagingMinor: null, mode: "markup", percent: "50", roundingStepMinor: 0 });
    expect(r.ok && r.priceMinor).toBe(kd("9.000"));
    // 0.333 × 1.335 = 0.444555 → 0.445 (never below the target markup)
    const odd = suggestPrice({ unitCostMinor: 333, packagingMinor: null, mode: "markup", percent: "33.5", roundingStepMinor: 0 });
    expect(odd.ok && odd.priceMinor).toBe(445);
  });

  it("applies optional KD rounding on top", () => {
    const r = suggestPrice({ unitCostMinor: kd("6.000"), packagingMinor: kd("0.260"), mode: "margin", percent: "40", roundingStepMinor: 250 });
    // 6.260 / 0.6 = 10.4333… → 10.434 → 10.500
    expect(r).toMatchObject({ ok: true, unroundedMinor: kd("10.434"), priceMinor: kd("10.500"), profitMinor: kd("4.240") });
  });

  it("explains why it cannot suggest a price", () => {
    const base = { packagingMinor: null, roundingStepMinor: 0 } as const;
    expect(suggestPrice({ ...base, unitCostMinor: null, mode: "margin", percent: "40" })).toEqual({ ok: false, reason: "noCost" });
    expect(suggestPrice({ ...base, unitCostMinor: 1000, mode: "margin", percent: "x" })).toEqual({ ok: false, reason: "invalidPercent" });
    expect(suggestPrice({ ...base, unitCostMinor: 1000, mode: "margin", percent: "100" })).toEqual({ ok: false, reason: "marginTooHigh" });
    expect(suggestPrice({ ...base, unitCostMinor: 1000, mode: "markup", percent: "10001" })).toEqual({ ok: false, reason: "markupTooHigh" });
  });

  it("stays exact for large amounts", () => {
    const r = suggestPrice({ unitCostMinor: 999_999_999, packagingMinor: null, mode: "markup", percent: "9999.99", roundingStepMinor: 1000 });
    expect(r.ok && Number.isSafeInteger(r.priceMinor)).toBe(true);
  });
});

describe("product validation", () => {
  const schema = productInputSchema("KWD");

  it("keeps an empty cost as unknown (null), never zero", () => {
    const r = schema.parse({ nameAr: "بوكس كوكيز", price: "4.500", cost: "", packagingCost: "" });
    expect(r).toMatchObject({ nameAr: "بوكس كوكيز", price: 4500, cost: null, packagingCost: null, type: "physical", isActive: true });
    expect(schema.parse({ nameAr: "x", price: "1", cost: "0" }).cost).toBe(0);
  });

  it("requires an Arabic name and a price", () => {
    const r = schema.safeParse({ nameAr: "  ", price: "" });
    expect(r.success).toBe(false);
    if (!r.success) {
      const paths = r.error.issues.map((i) => `${i.path.join(".")}:${i.message}`);
      expect(paths).toContain("nameAr:requiredField");
      expect(paths).toContain("price:requiredField");
    }
  });

  it("rejects more decimals than the currency has and negative money", () => {
    expect(schema.safeParse({ nameAr: "x", price: "1.2345" }).success).toBe(false);
    expect(schema.safeParse({ nameAr: "x", price: "-1" }).success).toBe(false);
  });

  it("parses whole-number fields, including Arabic digits", () => {
    const r = schema.parse({ nameAr: "x", price: "1", prepMinutes: "٤٥", trackInventory: true, openingStock: "12", lowStockThreshold: "3" });
    expect(r).toMatchObject({ prepMinutes: 45, openingStock: 12, lowStockThreshold: 3, trackInventory: true });
    expect(schema.safeParse({ nameAr: "x", price: "1", openingStock: "1.5" }).success).toBe(false);
    expect(schema.safeParse({ nameAr: "x", price: "1", lowStockThreshold: "-1" }).success).toBe(false);
  });

  it("trims SKU and treats empty as none; checks the type and category id", () => {
    expect(schema.parse({ nameAr: "x", price: "1", sku: "  CK-1 " }).sku).toBe("CK-1");
    expect(schema.parse({ nameAr: "x", price: "1", sku: "" }).sku).toBeNull();
    expect(schema.safeParse({ nameAr: "x", price: "1", type: "rental" }).success).toBe(false);
    expect(schema.safeParse({ nameAr: "x", price: "1", categoryId: "nope" }).success).toBe(false);
    expect(schema.parse({ nameAr: "x", price: "1", categoryId: "" }).categoryId).toBeNull();
  });

  it("lets option price and cost fall back to the product", () => {
    const v = variantInputSchema("KWD").parse({ name: "كبير / عود", price: "", cost: "" });
    expect(v).toMatchObject({ name: "كبير / عود", price: null, cost: null, isActive: true, openingStock: null });
    expect(variantInputSchema("KWD").safeParse({ name: "" }).success).toBe(false);
  });
});

describe("stock adjustments", () => {
  it("signs the change by reason", () => {
    expect(stockDelta("purchase", 5, "out")).toBe(5);
    expect(stockDelta("damaged", 2, "in")).toBe(-2);
    expect(stockDelta("adjustment", 3, "in")).toBe(3);
    expect(stockDelta("adjustment", 3, "out")).toBe(-3);
    expect(() => stockDelta("purchase", 0, "in")).toThrow(RangeError);
    expect(() => stockDelta("purchase", 1.5, "in")).toThrow(RangeError);
  });

  it("validates whole positive quantities and known reasons", () => {
    expect(adjustStockSchema.parse({ productId: UUID, reason: "damaged", quantity: "4" })).toMatchObject({ delta: -4, variantId: null });
    expect(adjustStockSchema.parse({ productId: UUID, reason: "adjustment", direction: "out", quantity: "٢" }).delta).toBe(-2);
    expect(adjustStockSchema.safeParse({ productId: UUID, reason: "purchase", quantity: "0" }).success).toBe(false);
    expect(adjustStockSchema.safeParse({ productId: UUID, reason: "purchase", quantity: "2.5" }).success).toBe(false);
    expect(adjustStockSchema.safeParse({ productId: UUID, reason: "purchase", quantity: "" }).success).toBe(false);
    expect(adjustStockSchema.safeParse({ productId: UUID, reason: "order_deduct", quantity: "1" }).success).toBe(false);
    expect(adjustStockSchema.safeParse({ productId: "x", reason: "purchase", quantity: "1" }).success).toBe(false);
  });
});

describe("image checks", () => {
  const bytes = (...b: number[]) => new Uint8Array(b);
  const ascii = (s: string) => Array.from(s, (c) => c.charCodeAt(0));

  it("detects JPEG, PNG and WebP by magic bytes", () => {
    expect(detectImageType(bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0))).toEqual({ mime: "image/jpeg", ext: "jpg" });
    expect(detectImageType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0))).toEqual({ mime: "image/png", ext: "png" });
    expect(detectImageType(bytes(...ascii("RIFF"), 1, 2, 3, 4, ...ascii("WEBPVP8 ")))).toEqual({ mime: "image/webp", ext: "webp" });
  });

  it("rejects everything else, whatever the file claims to be", () => {
    expect(detectImageType(bytes(...ascii("<svg xmlns")))).toBeNull();
    expect(detectImageType(bytes(...ascii("GIF89a")))).toBeNull();
    expect(detectImageType(bytes(...ascii("%PDF-1.7")))).toBeNull();
    expect(detectImageType(bytes(...ascii("RIFF"), 0, 0, 0, 0, ...ascii("WAVE")))).toBeNull();
    expect(detectImageType(bytes(0xff, 0xd8))).toBeNull();
    expect(detectImageType(new Uint8Array())).toBeNull();
  });

  it("reports size and type problems", () => {
    expect(imageProblem(new Uint8Array())).toBe("imageEmpty");
    const big = new Uint8Array(IMAGE_MAX_BYTES + 1);
    big.set([0xff, 0xd8, 0xff]);
    expect(imageProblem(big)).toBe("imageTooLarge");
    expect(imageProblem(bytes(1, 2, 3, 4))).toBe("imageType");
    expect(imageProblem(bytes(0xff, 0xd8, 0xff, 0xdb))).toBeNull();
  });
});
