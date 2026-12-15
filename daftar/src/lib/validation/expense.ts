import { z } from "zod";
import { getDaysInMonth } from "date-fns";
import { PAYMENT_METHODS } from "@/lib/finance/types";
import { addDaysIso, isIsoDate } from "@/lib/finance/period";
import { dateField, emptyToNull, moneyField, optionalText, optionalUuid, requiredText } from "./common";

export const EXPENSE_KINDS = ["operating", "stock"] as const;
export type ExpenseKind = (typeof EXPENSE_KINDS)[number];

export const EXPENSE_FREQUENCIES = ["weekly", "monthly", "yearly"] as const;
export type ExpenseFrequency = (typeof EXPENSE_FREQUENCIES)[number];

/** Receipts: images or PDF, at most 10 MB. The file's first bytes are checked on the server. */
export const RECEIPT_MAX_BYTES = 10 * 1024 * 1024;
export const RECEIPT_TYPES = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "application/pdf": "pdf",
} as const;
export type ReceiptMime = keyof typeof RECEIPT_TYPES;

export function isReceiptMime(value: unknown): value is ReceiptMime {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(RECEIPT_TYPES, value);
}

/** Detects the real file type from its first bytes (never trust the name or the browser's type). */
export function sniffReceiptType(bytes: Uint8Array): ReceiptMime | null {
  const b = (i: number) => bytes[i] ?? -1;
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));
  if (b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return "image/jpeg";
  if ([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b(i) === v)) return "image/png";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  if (ascii(0, 5) === "%PDF-") return "application/pdf";
  // ISO base media (HEIC/HEIF): "ftyp" box at offset 4 with an image brand.
  if (ascii(4, 8) === "ftyp" && ["heic", "heix", "hevc", "heim", "heis", "mif1", "msf1"].includes(ascii(8, 12))) return "image/heic";
  return null;
}

const requiredDate = dateField.transform((v, ctx) => {
  if (v === null) {
    ctx.addIssue({ code: "custom", message: "requiredField" });
    return z.NEVER;
  }
  return v;
});
const requiredUuid = z.preprocess((v) => (typeof v === "string" ? v : ""), z.string().min(1, "requiredField").uuid("requiredField"));
const methodField = z.preprocess(emptyToNull, z.enum(PAYMENT_METHODS).nullable()).optional().transform((v) => v ?? null);

export function expenseInputSchema(currency: string) {
  return z.object({
    clientRequestId: optionalUuid,
    amount: moneyField(currency, { required: true, positive: true }),
    spentOn: requiredDate,
    categoryId: requiredUuid,
    description: optionalText(300),
    supplier: optionalText(120),
    paymentMethod: methodField,
    orderId: optionalUuid,
    notes: optionalText(1000),
    /**
     * Storage path returned by the upload step; checked on the server (prefix, type, size).
     * On edit: omitted = keep the current receipt, null or "" = remove it.
     */
    receiptPath: z
      .union([z.string().max(300), z.null()])
      .optional()
      .transform((v) => (v === "" ? null : v)),
  });
}
export type ExpenseInput = z.infer<ReturnType<typeof expenseInputSchema>>;

export const expenseCategoryInputSchema = z
  .object({
    nameAr: requiredText(60),
    nameEn: optionalText(60),
    kind: z.enum(EXPENSE_KINDS).default("operating"),
  })
  .transform((v) => ({ ...v, nameEn: v.nameEn ?? v.nameAr }));
export type ExpenseCategoryInput = z.infer<typeof expenseCategoryInputSchema>;

export function recurringExpenseInputSchema(currency: string) {
  return z.object({
    categoryId: requiredUuid,
    amount: moneyField(currency, { required: true, positive: true }),
    description: requiredText(200),
    supplier: optionalText(120),
    paymentMethod: methodField,
    frequency: z.enum(EXPENSE_FREQUENCIES),
    nextRunOn: requiredDate,
    isActive: z.boolean().default(true),
  });
}
export type RecurringExpenseInput = z.infer<ReturnType<typeof recurringExpenseInputSchema>>;

export const receiptUploadRequestSchema = z.object({
  type: z.string().refine(isReceiptMime, "validation"),
  size: z.number().int().positive().max(RECEIPT_MAX_BYTES, "tooLong"),
});

// ---------------------------------------------------------------------------
// Recurring schedule maths (pure; dates are yyyy-MM-dd in the business time zone)
// ---------------------------------------------------------------------------

function parts(date: string): [number, number, number] {
  const [y, m, d] = date.split("-").map(Number);
  return [y ?? 1970, m ?? 1, d ?? 1];
}

function isoOf(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function clampedDay(y: number, m: number, day: number): number {
  return Math.min(day, getDaysInMonth(new Date(y, m - 1, 1)));
}

/**
 * The run after `current`. Monthly and yearly runs follow the anchor's day of the month whenever the month
 * has it, so an expense anchored on Jan 31 runs on Feb 28 (29 in a leap year), then Mar 31 again.
 * Yearly runs keep the anchor's month too (Feb 29 → Feb 28 in common years → Feb 29 in the next leap year).
 */
export function nextRunDate(current: string, frequency: ExpenseFrequency, anchor: string = current): string {
  if (!isIsoDate(current)) throw new RangeError(`Invalid date: ${current}`);
  const [, anchorMonth, anchorDay] = parts(isIsoDate(anchor) ? anchor : current);
  const [y, m] = parts(current);
  switch (frequency) {
    case "weekly":
      return addDaysIso(current, 7);
    case "monthly": {
      const ny = m === 12 ? y + 1 : y;
      const nm = m === 12 ? 1 : m + 1;
      return isoOf(ny, nm, clampedDay(ny, nm, anchorDay));
    }
    case "yearly":
      return isoOf(y + 1, anchorMonth, clampedDay(y + 1, anchorMonth, anchorDay));
  }
}

export const MAX_CATCH_UP_RUNS = 12;

/**
 * Runs that are due on or before `today`, starting at `nextRunOn`, and the following run date.
 * When more than `max` runs were missed, only the most recent `max` are returned (older ones are skipped,
 * never created later), so a long outage cannot flood the books.
 */
export function dueRuns(
  nextRunOn: string,
  frequency: ExpenseFrequency,
  anchor: string | null | undefined,
  today: string,
  max: number = MAX_CATCH_UP_RUNS,
): { runs: string[]; skipped: number; nextRunOn: string } {
  const due: string[] = [];
  let d = nextRunOn;
  // Weekly over a century is ~5,200 steps; anything beyond is a corrupt date, not a schedule.
  for (let guard = 0; d <= today && guard < 10_000; guard++) {
    due.push(d);
    d = nextRunDate(d, frequency, anchor ?? nextRunOn);
  }
  const runs = due.slice(-Math.max(0, max));
  return { runs, skipped: due.length - runs.length, nextRunOn: d };
}
