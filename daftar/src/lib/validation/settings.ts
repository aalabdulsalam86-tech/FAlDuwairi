import { z } from "zod";
import { parseMoney } from "@/lib/money";
import { normalizePhone } from "@/lib/phone";
import { GOVERNORATES } from "@/lib/kuwait/areas";
import { TEMPLATE_KEYS } from "@/lib/whatsapp";
import { CATEGORIES, instagramField, orderPrefixField, SALES_CHANNELS, slotsField, slugField } from "./onboarding";

/**
 * Settings input rules (shared by the settings forms and their server actions).
 * Field error keys: `settings.fieldErrors.*`, then `onboarding.fieldErrors.*` / `auth.fieldErrors.*`, then `errors.*`.
 */

const optionalText = (max: number) =>
  z
    .string()
    .max(max, "tooLong")
    .optional()
    .nullable()
    .transform((v) => (v && v.trim() ? v.trim() : null));

export function businessProfileSchema(country: string) {
  return z.object({
    name: z.string().trim().min(1, "requiredField").max(120, "tooLong"),
    slug: slugField,
    category: z.enum(CATEGORIES, "requiredField"),
    channels: z.array(z.enum(SALES_CHANNELS)).max(SALES_CHANNELS.length).transform((l) => [...new Set(l)]),
    phone: z
      .string()
      .max(40, "tooLong")
      .optional()
      .nullable()
      .transform((v, ctx) => {
        if (!v || !v.trim()) return null;
        const n = normalizePhone(v, country);
        if (!n) {
          ctx.addIssue({ code: "custom", message: "invalidPhone" });
          return z.NEVER;
        }
        return n;
      }),
    instagram: instagramField,
    address: optionalText(300),
    orderPrefix: orderPrefixField,
  });
}
export type BusinessProfileInput = z.output<ReturnType<typeof businessProfileSchema>>;

export const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6] as const;
export const STOCK_DEDUCT_OPTIONS = ["confirmed", "completed"] as const;
export const MAX_ZONES = 200;

export function deliverySettingsSchema(currency: string) {
  return z
    .object({
      slots: slotsField,
      maxOrdersPerDay: z.preprocess(
        (v) => (v === "" || v === null || v === undefined ? null : v),
        z.coerce.number("positiveNumber").int("positiveNumber").min(1, "positiveNumber").max(10_000, "tooLong").nullable(),
      ),
      closedWeekdays: z
        .array(z.coerce.number().int().min(0).max(6))
        .max(7)
        .transform((l) => [...new Set(l)].sort((a, b) => a - b)),
      stockDeductOn: z.enum(STOCK_DEDUCT_OPTIONS),
      zones: z
        .array(
          z.object({
            governorate: z.enum(GOVERNORATES, "requiredField"),
            area: optionalText(80),
            fee: z.string().max(20, "tooLong"),
            isActive: z.boolean().default(true),
          }),
        )
        .max(MAX_ZONES, "tooLong"),
    })
    .transform((v, ctx) => {
      const seen = new Set<string>();
      const zones: { governorate: (typeof GOVERNORATES)[number]; area: string | null; feeMinor: number; isActive: boolean }[] = [];
      v.zones.forEach((z0, i) => {
        const fee = z0.fee.trim() ? parseMoney(z0.fee, currency) : null;
        if (!z0.fee.trim()) ctx.addIssue({ code: "custom", message: "requiredField", path: ["zones", i, "fee"] });
        else if (fee === null || fee < 0) ctx.addIssue({ code: "custom", message: "invalidAmount", path: ["zones", i, "fee"] });
        const key = `${z0.governorate}|${(z0.area ?? "").toLowerCase()}`;
        if (seen.has(key)) ctx.addIssue({ code: "custom", message: "duplicateZone", path: ["zones", i, "area"] });
        seen.add(key);
        if (fee !== null && fee >= 0) zones.push({ governorate: z0.governorate, area: z0.area, feeMinor: fee, isActive: z0.isActive });
      });
      return { ...v, zones };
    });
}
export type DeliverySettingsInput = z.output<ReturnType<typeof deliverySettingsSchema>>;

export const INVOICE_LANGUAGES = ["ar", "en", "bilingual"] as const;
export const INVOICE_THEMES = ["classic", "minimal", "bold"] as const;

export const invoiceSettingsSchema = z.object({
  invoicePrefix: orderPrefixField,
  invoiceLanguage: z.enum(INVOICE_LANGUAGES),
  invoiceTheme: z.enum(INVOICE_THEMES),
  invoiceTerms: optionalText(2000),
  invoiceFooter: optionalText(500),
  paymentInstructions: optionalText(1000),
  invoiceDueDays: z.coerce.number("dueDaysRange").int("dueDaysRange").min(0, "dueDaysRange").max(365, "dueDaysRange"),
  showInvoiceQr: z.boolean(),
});
export type InvoiceSettingsInput = z.output<typeof invoiceSettingsSchema>;

export const templateSchema = z.object({
  key: z.enum(TEMPLATE_KEYS),
  language: z.enum(["ar", "en"]),
  body: z.string().trim().min(1, "requiredField").max(2000, "tooLong"),
});

export const THEMES = ["light", "dark", "system"] as const;

export const profileSchema = z.object({
  fullName: z.string().trim().min(1, "requiredField").max(120, "tooLong"),
  locale: z.enum(["ar", "en"]),
  theme: z.enum(THEMES),
});

export const deleteBusinessSchema = z.object({ confirmation: z.string().trim().min(1, "requiredField") });

/** Logo files: what the upload accepts. The bytes are checked too (detectImageType), never only the name. */
export const LOGO_MAX_BYTES = 2 * 1024 * 1024;
export const LOGO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type LogoType = (typeof LOGO_TYPES)[number];

/** Identifies JPEG/PNG/WebP from the first bytes (magic numbers). */
export function detectImageType(bytes: Uint8Array): { mime: LogoType; ext: "jpg" | "png" | "webp" } | null {
  const b = bytes;
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (b.length >= 8 && png.every((v, i) => b[i] === v)) return { mime: "image/png", ext: "png" };
  const ascii = (from: number, to: number) => String.fromCharCode(...b.slice(from, to));
  if (b.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return { mime: "image/webp", ext: "webp" };
  return null;
}

/** CSV cell: quoted when needed; text starting with = + - @ (formula injection in spreadsheets) is prefixed with '. */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let s: string;
  if (value instanceof Date) s = value.toISOString();
  else if (typeof value === "object") s = JSON.stringify(value);
  else s = String(value);
  // Plain signed numbers ("-1.500", "+96550001234") are data, not formulas: leave them as they are.
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(s) && !/^[-+]?\d+(?:\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** CSV with a UTF-8 BOM (Excel opens Arabic text correctly) and CRLF line endings. */
export function toCsv(columns: readonly string[], rows: readonly Record<string, unknown>[]): string {
  const lines = [columns.map(csvCell).join(",")];
  for (const row of rows) lines.push(columns.map((c) => csvCell(row[c])).join(","));
  return `﻿${lines.join("\r\n")}\r\n`;
}
