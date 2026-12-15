import { z } from "zod";
import { parseMoney } from "@/lib/money";
import { normalizePhone } from "@/lib/phone";
import { isIsoDate } from "@/lib/finance/period";

/** Money typed by the user ("12.750") → integer minor units. Empty → null. */
export function moneyField(currency: string, opts: { required?: boolean; positive?: boolean } = {}) {
  return z
    .union([z.string(), z.number(), z.null()])
    // .optional() before the transform keeps the key optional in objects (Zod 4 treats transformed keys as required).
    .optional()
    .transform((v, ctx) => {
      if (v === null || v === undefined || (typeof v === "string" && v.trim() === "")) {
        if (opts.required) ctx.addIssue({ code: "custom", message: "requiredField" });
        return null;
      }
      const minor = parseMoney(v, currency);
      if (minor === null || minor < 0) {
        ctx.addIssue({ code: "custom", message: "invalidAmount" });
        return z.NEVER;
      }
      if (opts.positive && minor === 0) {
        ctx.addIssue({ code: "custom", message: "positiveNumber" });
        return z.NEVER;
      }
      return minor;
    });
}

export const optionalText = (max: number) =>
  z
    .string()
    .max(max, "tooLong")
    .optional()
    .nullable()
    .transform((v) => (v && v.trim() ? v.trim() : null));

export const requiredText = (max: number) => z.string().trim().min(1, "requiredField").max(max, "tooLong");

export const phoneField = z
  .string()
  .optional()
  .nullable()
  .transform((v, ctx) => {
    if (!v || !v.trim()) return null;
    const n = normalizePhone(v);
    if (!n) {
      ctx.addIssue({ code: "custom", message: "invalidPhone" });
      return z.NEVER;
    }
    return n;
  });

export const dateField = z
  .string()
  .optional()
  .nullable()
  .transform((v, ctx) => {
    if (!v) return null;
    if (!isIsoDate(v)) {
      ctx.addIssue({ code: "custom", message: "invalidDate" });
      return z.NEVER;
    }
    return v;
  });

/** Treats "" from form selects as null. */
export const emptyToNull = (v: unknown) => (v === "" || v === undefined ? null : v);

export const uuidField = z.string().uuid();
export const optionalUuid = z
  .string()
  .optional()
  .nullable()
  .transform((v) => (v && v.length > 0 ? v : null))
  .pipe(z.string().uuid().nullable());

/** Flatten Zod issues to { field: messageKey } for forms. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".");
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}
