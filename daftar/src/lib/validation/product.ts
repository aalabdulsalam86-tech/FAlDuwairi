import { z } from "zod";
import { moneyField, optionalText, optionalUuid, requiredText } from "./common";

export const PRODUCT_TYPES = ["physical", "made_to_order", "custom", "service", "digital"] as const;
export type ProductType = (typeof PRODUCT_TYPES)[number];

/** Largest stock count or threshold we accept from a form (matches int columns with plenty of room). */
export const MAX_STOCK = 1_000_000;

/** Optional whole number typed in a form ("" → null). Latin or Arabic-Indic digits. */
function optionalInt(opts: { min: number; max: number }) {
  return (
    z
      .union([z.string(), z.number(), z.null()])
      // .optional() before the transform keeps the key optional in objects (Zod 4 treats transformed keys as required).
      .optional()
      .transform((v, ctx) => {
        if (v === null || v === undefined || (typeof v === "string" && v.trim() === "")) return null;
        const s = typeof v === "number" ? String(v) : toLatinDigits(v.trim());
        if (!/^-?\d+$/.test(s)) {
          ctx.addIssue({ code: "custom", message: "validation" });
          return z.NEVER;
        }
        const n = Number.parseInt(s, 10);
        if (!Number.isSafeInteger(n) || n < opts.min || n > opts.max) {
          ctx.addIssue({ code: "custom", message: n < opts.min && opts.min > 0 ? "positiveNumber" : "validation" });
          return z.NEVER;
        }
        return n;
      })
  );
}

function toLatinDigits(s: string): string {
  return s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

const skuField = z
  .string()
  .max(60, "tooLong")
  .optional()
  .nullable()
  .transform((v) => (v && v.trim() ? v.trim() : null));

export function productInputSchema(currency: string) {
  return z.object({
    nameAr: requiredText(120),
    nameEn: optionalText(120),
    description: optionalText(2000),
    categoryId: optionalUuid,
    type: z.enum(PRODUCT_TYPES).default("physical"),
    sku: skuField,
    price: moneyField(currency, { required: true }),
    /** null = cost unknown. Never defaulted to zero. */
    cost: moneyField(currency),
    packagingCost: moneyField(currency),
    prepMinutes: optionalInt({ min: 0, max: 100_000 }),
    isActive: z.boolean().default(true),
    trackInventory: z.boolean().default(false),
    /** Only used when tracking starts (new product, or tracking switched on with no stock yet). */
    openingStock: optionalInt({ min: 0, max: MAX_STOCK }),
    lowStockThreshold: optionalInt({ min: 0, max: MAX_STOCK }),
  });
}
export type ProductInput = z.infer<ReturnType<typeof productInputSchema>>;

export function variantInputSchema(currency: string) {
  return z.object({
    name: requiredText(80),
    /** null = use the product price. */
    price: moneyField(currency),
    /** null = use the product cost. */
    cost: moneyField(currency),
    sku: skuField,
    isActive: z.boolean().default(true),
    /** Opening stock for a new option of a tracked product. Later changes go through stock adjustments. */
    openingStock: optionalInt({ min: 0, max: MAX_STOCK }),
  });
}
export type VariantInput = z.infer<ReturnType<typeof variantInputSchema>>;

export const categoryNameSchema = z.string().trim().min(1, "requiredField").max(60, "tooLong");

// ---------------------------------------------------------------------------
// Stock adjustments
// ---------------------------------------------------------------------------

/** Manual stock reasons staff can pick. Order-driven reasons are written by app.order_stock only. */
export const ADJUST_REASONS = ["purchase", "adjustment", "damaged"] as const;
export type AdjustReason = (typeof ADJUST_REASONS)[number];

export const MOVEMENT_REASONS = ["initial", "purchase", "adjustment", "damaged", "order_deduct", "order_restore", "return"] as const;
export type MovementReason = (typeof MOVEMENT_REASONS)[number];

/**
 * Signed stock change for a manual adjustment: purchases add, damage removes, and a count adjustment
 * goes either way. Quantities are whole units.
 */
export function stockDelta(reason: AdjustReason, quantity: number, direction: "in" | "out"): number {
  if (!Number.isSafeInteger(quantity) || quantity <= 0) throw new RangeError("quantity must be a positive integer");
  if (reason === "purchase") return quantity;
  if (reason === "damaged") return -quantity;
  return direction === "out" ? -quantity : quantity;
}

export const adjustStockSchema = z
  .object({
    productId: z.string().uuid(),
    variantId: optionalUuid,
    reason: z.enum(ADJUST_REASONS),
    direction: z.enum(["in", "out"]).default("in"),
    quantity: optionalInt({ min: 1, max: MAX_STOCK }),
    note: optionalText(300),
  })
  .superRefine((v, ctx) => {
    if (v.quantity === null) ctx.addIssue({ code: "custom", path: ["quantity"], message: "requiredField" });
  })
  .transform((v) => ({ ...v, delta: stockDelta(v.reason, v.quantity ?? 1, v.direction) }));
export type AdjustStockInput = z.infer<typeof adjustStockSchema>;

export const inventorySettingsSchema = z.object({
  enabled: z.boolean(),
  deductOn: z.enum(["confirmed", "completed"]),
});

// ---------------------------------------------------------------------------
// Product images
// ---------------------------------------------------------------------------

export const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const IMAGE_ACCEPT = "image/jpeg,image/png,image/webp";

export interface DetectedImage {
  mime: "image/jpeg" | "image/png" | "image/webp";
  ext: "jpg" | "png" | "webp";
}

/**
 * Identifies JPEG, PNG and WebP from the file's first bytes (magic numbers). The browser-reported
 * type and the file name are not trusted.
 */
export function detectImageType(bytes: Uint8Array): DetectedImage | null {
  const at = (i: number) => bytes[i];
  if (bytes.length >= 3 && at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length >= 8 && png.every((b, i) => at(i) === b)) return { mime: "image/png", ext: "png" };
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return { mime: "image/webp", ext: "webp" };
  return null;
}

/** Error key for an uploaded image, or null when it is acceptable. */
export function imageProblem(bytes: Uint8Array): "imageTooLarge" | "imageType" | "imageEmpty" | null {
  if (bytes.length === 0) return "imageEmpty";
  if (bytes.length > IMAGE_MAX_BYTES) return "imageTooLarge";
  return detectImageType(bytes) ? null : "imageType";
}
