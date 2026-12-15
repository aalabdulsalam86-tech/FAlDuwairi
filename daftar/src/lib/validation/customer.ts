import { z } from "zod";
import { normalizeDigits } from "@/lib/money";
import { normalizePhone } from "@/lib/phone";
import { addDaysIso } from "@/lib/finance/period";
import { findArea, type Governorate, type KuwaitAddress } from "@/lib/kuwait/areas";
import { addressSchema } from "./order";
import { optionalText, phoneField, requiredText } from "./common";

// ---------------------------------------------------------------------------
// Customer form
// ---------------------------------------------------------------------------

export const CUSTOMER_LANGUAGES = ["ar", "en"] as const;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const INSTAGRAM_RE = /^[A-Za-z0-9._]{1,30}$/;

export function isEmail(value: string): boolean {
  return value.length <= 254 && EMAIL_RE.test(value);
}

/** "@rose.kw", "rose.kw", "https://instagram.com/rose.kw/?igsh=…" → "rose.kw". Null when it is not a handle. */
export function normalizeInstagram(input: string | null | undefined): string | null {
  if (!input) return null;
  let s = input.trim();
  const url = /^(?:https?:\/\/)?(?:www\.)?(?:instagram\.com|instagr\.am)\/([^/?#\s]+)/i.exec(s);
  if (url?.[1]) s = url[1];
  s = s.replace(/^@+/, "").trim();
  return INSTAGRAM_RE.test(s) ? s : null;
}

export const instagramField = z
  .string()
  .optional()
  .nullable()
  .transform((v, ctx) => {
    if (!v || !v.trim()) return null;
    const handle = normalizeInstagram(v);
    if (!handle) {
      ctx.addIssue({ code: "custom", message: "invalidInstagram" });
      return z.NEVER;
    }
    return handle;
  });

export const emailField = z
  .string()
  .optional()
  .nullable()
  .transform((v, ctx) => {
    if (!v || !v.trim()) return null;
    const email = v.trim().toLowerCase();
    if (!isEmail(email)) {
      ctx.addIssue({ code: "custom", message: "invalidEmail" });
      return z.NEVER;
    }
    return email;
  });

export const customerInputSchema = z.object({
  name: requiredText(120),
  phone: phoneField,
  whatsapp: phoneField,
  instagram: instagramField,
  email: emailField,
  preferredLanguage: z.enum(CUSTOMER_LANGUAGES).default("ar"),
  marketingConsent: z.boolean().default(false),
  notes: optionalText(2000),
  address: addressSchema.optional().nullable(),
});
export type CustomerInput = z.infer<typeof customerInputSchema>;

export const customerAddressSchema = addressSchema.extend({
  label: optionalText(40),
  isDefault: z.boolean().default(false),
});
export type CustomerAddressInput = z.infer<typeof customerAddressSchema>;

export const noteSchema = z.object({ body: z.string().trim().min(1, "requiredField").max(4000, "tooLong") });
export const tagNameSchema = z.string().trim().min(1, "requiredField").max(40, "tooLong");

const ADDRESS_KEYS = [
  "governorate",
  "area",
  "block",
  "street",
  "avenue",
  "building",
  "floor",
  "apartment",
  "paciNumber",
  "landmark",
  "mapsUrl",
  "instructions",
] as const satisfies readonly (keyof KuwaitAddress)[];

/** True when no address field has a value (the form sends an empty address by default). */
export function isEmptyAddress(a: KuwaitAddress | null | undefined): boolean {
  if (!a) return true;
  return ADDRESS_KEYS.every((k) => {
    const v = a[k];
    return v === null || v === undefined || String(v).trim() === "";
  });
}

// ---------------------------------------------------------------------------
// Segments (computed from order data and business_settings.segment_rules; never stored)
// ---------------------------------------------------------------------------

export const SEGMENTS = ["new", "repeat", "frequent", "high_value", "inactive", "has_balance"] as const;
export type Segment = (typeof SEGMENTS)[number];
/** Segments that reveal money; hidden from staff who cannot see amounts. */
export const MONEY_SEGMENTS: readonly Segment[] = ["high_value", "has_balance"];

export interface SegmentRules {
  highValueMinor: number;
  inactiveDays: number;
  frequentOrders: number;
}

export const DEFAULT_SEGMENT_RULES: SegmentRules = { highValueMinor: 100_000, inactiveDays: 60, frequentOrders: 5 };
/** A customer is "new" when their first order is within this many days. */
export const NEW_CUSTOMER_DAYS = 30;

export function isSegment(value: unknown): value is Segment {
  return typeof value === "string" && (SEGMENTS as readonly string[]).includes(value);
}

/** Reads the business's segment rules, falling back to defaults for missing or invalid values. */
export function parseSegmentRules(raw: unknown): SegmentRules {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const int = (v: unknown, fallback: number, min: number) =>
    typeof v === "number" && Number.isSafeInteger(v) && v >= min ? v : fallback;
  return {
    highValueMinor: int(r.highValueMinor, DEFAULT_SEGMENT_RULES.highValueMinor, 0),
    inactiveDays: int(r.inactiveDays, DEFAULT_SEGMENT_RULES.inactiveDays, 1),
    frequentOrders: int(r.frequentOrders, DEFAULT_SEGMENT_RULES.frequentOrders, 2),
  };
}

export interface SegmentCutoffs {
  /** First order on or after this date → "new". */
  newSince: string;
  /** Last order (or, with no orders, the date the customer was added) before this date → "inactive". */
  inactiveBefore: string;
}

export function segmentCutoffs(today: string, rules: SegmentRules): SegmentCutoffs {
  return { newSince: addDaysIso(today, -NEW_CUSTOMER_DAYS), inactiveBefore: addDaysIso(today, -rules.inactiveDays) };
}

export interface SegmentStats {
  orderCount: number;
  totalSpentMinor: number;
  outstandingMinor: number;
  firstOrderDate: string | null;
  lastOrderDate: string | null;
  /** yyyy-MM-dd the customer was added (business time zone). */
  createdDate: string;
}

/** Same rules as the SQL filters in services/customers.ts; keep both in step. */
export function customerSegments(s: SegmentStats, rules: SegmentRules, today: string): Segment[] {
  const cut = segmentCutoffs(today, rules);
  const out: Segment[] = [];
  if (s.firstOrderDate !== null && s.firstOrderDate >= cut.newSince) out.push("new");
  if (s.orderCount >= 2) out.push("repeat");
  if (s.orderCount >= rules.frequentOrders) out.push("frequent");
  if (s.totalSpentMinor >= rules.highValueMinor && s.orderCount > 0) out.push("high_value");
  if ((s.lastOrderDate ?? s.createdDate) < cut.inactiveBefore) out.push("inactive");
  if (s.outstandingMinor > 0) out.push("has_balance");
  return out;
}

// ---------------------------------------------------------------------------
// CSV (import and export)
// ---------------------------------------------------------------------------

export const IMPORT_MAX_ROWS = 2000;
export const IMPORT_FIELDS = ["name", "phone", "instagram", "email", "area", "notes"] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];

export function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** Comma, semicolon (Excel in some regional settings) or tab: whichever appears most in the header line. */
export function detectDelimiter(text: string): "," | ";" | "\t" {
  const counts = { ",": 0, ";": 0, "\t": 0 };
  let inQuotes = false;
  for (const ch of text) {
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes) {
      if (ch === "\n" || ch === "\r") break;
      if (ch === "," || ch === ";" || ch === "\t") counts[ch]++;
    }
  }
  if (counts[";"] > counts[","] && counts[";"] >= counts["\t"]) return ";";
  if (counts["\t"] > counts[","]) return "\t";
  return ",";
}

/** RFC 4180 parser: quoted fields, doubled quotes, newlines inside quotes, CRLF/LF, UTF-8 BOM. Skips blank lines. */
export function parseCsv(input: string, delimiter?: string): string[][] {
  const text = stripBom(input);
  const d = delimiter ?? detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let quoted = false;
  const endField = () => {
    row.push(quoted ? field : field.trim());
    field = "";
    quoted = false;
  };
  const endRow = () => {
    endField();
    if (row.some((c) => c !== "")) rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += ch;
      continue;
    }
    if (ch === '"' && field.trim() === "" && !quoted) {
      inQuotes = true;
      quoted = true;
      field = "";
    } else if (ch === d) endField();
    else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      endRow();
    } else if (!quoted) field += ch;
  }
  if (field !== "" || row.length > 0 || quoted) endRow();
  return rows;
}

const CSV_INJECTION_RE = /^[=+\-@\t\r]/;

/** One CSV cell. Text starting with = + - @ is prefixed with ' so spreadsheets never run it as a formula. */
export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  let s = String(value);
  if (typeof value === "string" && CSV_INJECTION_RE.test(s)) s = `'${s}`;
  return /[",;\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** A CSV document Excel opens correctly in Arabic: UTF-8 with BOM, CRLF line ends. */
export function toCsv(rows: (string | number | null | undefined)[][]): string {
  return "﻿" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

/** Undoes csvCell's formula guard so an exported file can be imported again. */
function unguard(cell: string): string {
  return /^'[=+\-@]/.test(cell) ? cell.slice(1) : cell;
}

function normalizeHeader(h: string): string {
  return normalizeDigits(h)
    .toLowerCase()
    .replace(/[ً-ْـ]/g, "") // harakat and tatweel
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[\s_\-.:*]+/g, " ")
    .trim();
}

const HEADER_ALIASES: Record<ImportField, string[]> = {
  name: ["name", "full name", "customer", "customer name", "client", "client name", "الاسم", "اسم", "اسم العميل", "العميل", "الاسم الكامل", "اسم الزبون", "الزبون"],
  phone: [
    "phone", "phone number", "mobile", "mobile number", "mobile phone", "tel", "telephone", "whatsapp", "whatsapp number",
    "رقم الهاتف", "الهاتف", "هاتف", "الرقم", "رقم", "رقم الجوال", "الجوال", "جوال", "الموبايل", "موبايل", "رقم الموبايل",
    "التلفون", "تلفون", "رقم التلفون", "واتساب", "الواتساب", "رقم الواتساب",
  ],
  instagram: ["instagram", "insta", "ig", "instagram handle", "instagram account", "انستغرام", "انستقرام", "انستجرام", "الانستغرام", "الانستقرام", "حساب الانستغرام", "انستا"],
  email: ["email", "e mail", "mail", "email address", "البريد", "البريد الالكتروني", "الايميل", "ايميل"],
  area: ["area", "region", "district", "city", "address", "المنطقه", "منطقه", "العنوان"],
  notes: ["notes", "note", "comments", "comment", "remarks", "ملاحظات", "ملاحظه", "تعليق"],
};

const ALIAS_LOOKUP = new Map<string, ImportField>(
  IMPORT_FIELDS.flatMap((f) => HEADER_ALIASES[f].map((a) => [normalizeHeader(a), f] as [string, ImportField])),
);

/** Column index for each recognised field (first matching column wins). */
export function mapHeaders(header: string[]): Partial<Record<ImportField, number>> {
  const out: Partial<Record<ImportField, number>> = {};
  header.forEach((h, i) => {
    const field = ALIAS_LOOKUP.get(normalizeHeader(h));
    if (field && out[field] === undefined) out[field] = i;
  });
  return out;
}

export interface ImportRow {
  /** Line number in the file (the header is line 1). */
  line: number;
  name: string;
  phone: string | null;
  instagram: string | null;
  email: string | null;
  /** Area slug when recognised, otherwise the text as typed. */
  area: string | null;
  governorate: Governorate | null;
  notes: string | null;
  /** field → message key (errors.json or customers.fieldErrors). */
  errors: Partial<Record<ImportField, string>>;
  /** Line of the first row in this file with the same phone, when this one repeats it. */
  duplicateOf: number | null;
}

export interface ParsedImport {
  rows: ImportRow[];
  columns: Partial<Record<ImportField, number>>;
  headerError: "empty" | "missingName" | "tooManyRows" | null;
}

/** Parses and validates an uploaded customer CSV. Pure: the service adds "already exists" from the database. */
export function parseCustomerCsv(text: string): ParsedImport {
  const table = parseCsv(text);
  if (table.length < 2) return { rows: [], columns: {}, headerError: "empty" };
  const columns = mapHeaders(table[0]!);
  if (columns.name === undefined) return { rows: [], columns, headerError: "missingName" };
  if (table.length - 1 > IMPORT_MAX_ROWS) return { rows: [], columns, headerError: "tooManyRows" };
  const seen = new Map<string, number>();
  const rows = table.slice(1).map((cells, i): ImportRow => {
    const cell = (f: ImportField) => {
      const idx = columns[f];
      const v = idx === undefined ? "" : unguard((cells[idx] ?? "").trim());
      return v === "" ? null : v;
    };
    const errors: ImportRow["errors"] = {};
    const name = cell("name") ?? "";
    if (!name) errors.name = "requiredField";
    else if (name.length > 120) errors.name = "tooLong";
    const rawPhone = cell("phone");
    const phone = rawPhone ? normalizePhone(rawPhone) : null;
    if (rawPhone && !phone) errors.phone = "invalidPhone";
    const rawInstagram = cell("instagram");
    const instagram = rawInstagram ? normalizeInstagram(rawInstagram) : null;
    if (rawInstagram && !instagram) errors.instagram = "invalidInstagram";
    const rawEmail = cell("email")?.toLowerCase() ?? null;
    if (rawEmail && !isEmail(rawEmail)) errors.email = "invalidEmail";
    const rawArea = cell("area");
    if (rawArea && rawArea.length > 80) errors.area = "tooLong";
    const known = rawArea ? findArea(rawArea) : null;
    const notes = cell("notes");
    if (notes && notes.length > 2000) errors.notes = "tooLong";
    const line = i + 2;
    let duplicateOf: number | null = null;
    if (phone) {
      duplicateOf = seen.get(phone) ?? null;
      if (duplicateOf === null) seen.set(phone, line);
    }
    return {
      line,
      name,
      phone,
      instagram,
      email: rawEmail && isEmail(rawEmail) ? rawEmail : null,
      area: known ? known.slug : rawArea,
      governorate: known ? known.governorate : null,
      notes,
      errors,
      duplicateOf,
    };
  });
  return { rows, columns, headerError: null };
}
