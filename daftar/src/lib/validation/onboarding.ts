import { z } from "zod";
import { CURRENCIES, isCurrencyCode, normalizeDigits, parseMoney, type CurrencyCode } from "@/lib/money";
import { normalizePhone } from "@/lib/phone";
import { GOVERNORATES, type Governorate } from "@/lib/kuwait/areas";

/** Business categories (labels: statuses.category.*). Matches the businesses.category check constraint. */
export const CATEGORIES = ["food", "desserts", "perfume", "clothing", "flowers", "services", "handmade", "ecommerce", "other"] as const;
export type Category = (typeof CATEGORIES)[number];

/** Where the merchant sells (labels: statuses.channel.*). */
export const SALES_CHANNELS = ["instagram", "whatsapp", "tiktok", "snapchat", "website", "store"] as const;
export type SalesChannel = (typeof SALES_CHANNELS)[number];

/** GCC countries with their default currency and time zone. */
export const COUNTRIES = [
  { code: "KW", currency: "KWD", timezone: "Asia/Kuwait" },
  { code: "SA", currency: "SAR", timezone: "Asia/Riyadh" },
  { code: "AE", currency: "AED", timezone: "Asia/Dubai" },
  { code: "QA", currency: "QAR", timezone: "Asia/Qatar" },
  { code: "BH", currency: "BHD", timezone: "Asia/Bahrain" },
  { code: "OM", currency: "OMR", timezone: "Asia/Muscat" },
] as const satisfies readonly { code: string; currency: CurrencyCode; timezone: string }[];
export type CountryCode = (typeof COUNTRIES)[number]["code"];
export const COUNTRY_CODES = COUNTRIES.map((c) => c.code) as unknown as readonly [CountryCode, ...CountryCode[]];
export const TIMEZONES = COUNTRIES.map((c) => c.timezone) as unknown as readonly [string, ...string[]];
export const CURRENCY_CODES = Object.keys(CURRENCIES) as unknown as readonly [CurrencyCode, ...CurrencyCode[]];

export function countryDefaults(code: string): { currency: CurrencyCode; timezone: string } {
  const c = COUNTRIES.find((x) => x.code === code) ?? COUNTRIES[0];
  return { currency: c.currency, timezone: c.timezone };
}

/** Same pattern as the businesses.slug check constraint: 3–40 chars, lowercase latin, digits and inner dashes. */
export const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;

/** Slugs that would clash with app routes or look official. */
export const RESERVED_SLUGS = new Set([
  "admin", "api", "app", "apps", "auth", "assets", "billing", "daftar", "dashboard", "demo", "help", "invoice", "invoices",
  "login", "logout", "onboarding", "order", "orders", "privacy", "quote", "register", "settings", "signup", "static",
  "support", "terms", "www", "mail", "root", "system", "test",
]);

export function isValidSlug(slug: string): boolean {
  return SLUG_RE.test(slug) && !slug.includes("--") && !RESERVED_SLUGS.has(slug);
}

const AR_TO_LATIN: Record<string, string> = {
  ا: "a", أ: "a", إ: "i", آ: "a", ٱ: "a", ب: "b", ت: "t", ث: "th", ج: "j", ح: "h", خ: "kh", د: "d", ذ: "th", ر: "r",
  ز: "z", س: "s", ش: "sh", ص: "s", ض: "d", ط: "t", ظ: "z", ع: "a", غ: "gh", ف: "f", ق: "q", ك: "k", ل: "l", م: "m",
  ن: "n", ه: "h", و: "w", ي: "y", ى: "a", ة: "a", ء: "", ئ: "e", ؤ: "o", پ: "p", چ: "ch", گ: "g", ڤ: "v",
};

/**
 * Suggests a latin slug from a business name in Arabic or English ("حلويات روز" → "hlwyat-rwz").
 * Returns "" when nothing usable is left; the caller then adds a fallback.
 */
export function slugify(name: string): string {
  let out = "";
  for (const ch of normalizeDigits(name.normalize("NFKD")).toLowerCase()) {
    if (/[a-z0-9]/.test(ch)) out += ch;
    else if (ch in AR_TO_LATIN) out += AR_TO_LATIN[ch];
    else if (/[\s\-_.]/.test(ch)) out += "-";
    // Diacritics, tatweel, emoji and other symbols are dropped.
  }
  out = out.replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 40).replace(/-$/, "");
  return out.length >= 3 ? out : "";
}

/** Order prefix from the slug ("rose-desserts" → "RD", "hlwyat" → "HL"). */
export function suggestOrderPrefix(slug: string): string {
  const words = slug.split("-").filter(Boolean);
  const initials = words.length >= 2 ? words.map((w) => w[0]).join("") : (words[0] ?? "").slice(0, 2);
  const prefix = initials.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4);
  return prefix.length >= 1 ? prefix : "DF";
}

/** "@my.shop", "instagram.com/my.shop/", "https://www.instagram.com/my.shop?igsh=…" → "my.shop". */
export function normalizeInstagram(input: string | null | undefined): string | null {
  if (!input) return null;
  let v = input.trim();
  const m = /^(?:https?:\/\/)?(?:www\.)?instagram\.com\/([^/?#]+)/i.exec(v);
  if (m?.[1]) v = m[1];
  v = v.replace(/^@+/, "").replace(/\/+$/, "");
  return v || null;
}

export const INSTAGRAM_RE = /^[A-Za-z0-9._]{1,30}$/;

export const ORDER_PREFIX_RE = /^[A-Z0-9]{1,6}$/;

export const MAX_SLOTS = 12;
export const SUGGESTED_SLOTS = ["10:00-12:00", "12:00-15:00", "15:00-18:00", "18:00-21:00"] as const;

export const slugField = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "requiredField")
  .refine((v) => v.length === 0 || SLUG_RE.test(v), "slugFormat")
  .refine((v) => !v.includes("--"), "slugFormat")
  .refine((v) => !RESERVED_SLUGS.has(v), "slugReserved");

export const orderPrefixField = z
  .string()
  .trim()
  .toUpperCase()
  .min(1, "requiredField")
  .refine((v) => v.length === 0 || ORDER_PREFIX_RE.test(v), "orderPrefixFormat");

export const instagramField = z
  .string()
  .max(200, "tooLong")
  .optional()
  .nullable()
  .transform((v) => normalizeInstagram(v))
  .refine((v) => v === null || INSTAGRAM_RE.test(v), "instagramFormat");

export const slotsField = z
  .array(z.string().trim().min(1, "requiredField").max(40, "tooLong"))
  .max(MAX_SLOTS, "tooManySlots")
  .transform((list) => [...new Set(list)]);

/** Form state of the onboarding wizard (strings as typed; parsed on submit). */
export interface OnboardingValues {
  name: string;
  slug: string;
  category: Category | "";
  channels: SalesChannel[];
  country: CountryCode;
  currency: CurrencyCode;
  timezone: string;
  orderPrefix: string;
  phone: string;
  instagram: string;
  /** Delivery fee per governorate as typed; "" = not delivered there (Kuwait only). */
  zones: Record<Governorate, string>;
  slots: string[];
  /** null = skipped. */
  product: { name: string; price: string; cost: string } | null;
}

export function blankOnboarding(): OnboardingValues {
  return {
    name: "",
    slug: "",
    category: "",
    channels: [],
    country: "KW",
    currency: "KWD",
    timezone: "Asia/Kuwait",
    orderPrefix: "",
    phone: "",
    instagram: "",
    zones: Object.fromEntries(GOVERNORATES.map((g) => [g, ""])) as Record<Governorate, string>,
    slots: [],
    product: null,
  };
}

export const ONBOARDING_STEPS = 7;

/** Which fields each wizard step owns (used to show only that step's errors). */
export const STEP_FIELDS: Record<number, string[]> = {
  1: ["name", "slug"],
  2: ["category"],
  3: ["channels"],
  4: ["country", "currency", "timezone", "orderPrefix"],
  5: ["phone", "instagram"],
  6: ["zones", "slots"],
  7: ["product"],
};

export function stepOfField(path: string): number {
  const root = path.split(".")[0] ?? "";
  for (const [step, fields] of Object.entries(STEP_FIELDS)) if (fields.includes(root)) return Number(step);
  return 1;
}

const moneyText = z.string().max(20, "tooLong").optional().nullable();

export const onboardingSchema = z
  .object({
    name: z.string().trim().min(1, "requiredField").max(120, "tooLong"),
    slug: slugField,
    category: z.enum(CATEGORIES, "requiredField"),
    channels: z.array(z.enum(SALES_CHANNELS)).max(SALES_CHANNELS.length).transform((l) => [...new Set(l)]),
    country: z.enum(COUNTRY_CODES),
    currency: z.enum(CURRENCY_CODES),
    timezone: z.enum(TIMEZONES),
    orderPrefix: orderPrefixField,
    phone: z.string().max(40, "tooLong").optional().nullable(),
    instagram: instagramField,
    zones: z.partialRecord(z.enum(GOVERNORATES), moneyText).optional(),
    slots: slotsField,
    product: z
      .object({
        name: z.string().trim().max(120, "tooLong"),
        price: moneyText,
        cost: moneyText,
      })
      .nullable()
      .optional(),
  })
  .transform((v, ctx) => {
    const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: "custom", message, path });
    const currency = isCurrencyCode(v.currency) ? v.currency : "KWD";

    let phone: string | null = null;
    if (v.phone && v.phone.trim()) {
      phone = normalizePhone(v.phone, v.country);
      if (!phone) issue(["phone"], "invalidPhone");
    }

    const zones: { governorate: Governorate; feeMinor: number }[] = [];
    if (v.country === "KW") {
      for (const g of GOVERNORATES) {
        const raw = v.zones?.[g];
        if (raw === undefined || raw === null || raw.trim() === "") continue;
        const fee = parseMoney(raw, currency);
        if (fee === null || fee < 0) issue(["zones", g], "invalidAmount");
        else zones.push({ governorate: g, feeMinor: fee });
      }
    }

    let product: { name: string; priceMinor: number; costMinor: number | null } | null = null;
    const p = v.product;
    if (p && (p.name || p.price || p.cost)) {
      if (!p.name) issue(["product", "name"], "requiredField");
      const price = p.price && p.price.trim() ? parseMoney(p.price, currency) : null;
      if (!p.price || !p.price.trim()) issue(["product", "price"], "requiredField");
      else if (price === null || price < 0) issue(["product", "price"], "invalidAmount");
      const cost = p.cost && p.cost.trim() ? parseMoney(p.cost, currency) : null;
      if (p.cost && p.cost.trim() && (cost === null || cost < 0)) issue(["product", "cost"], "invalidAmount");
      if (p.name && price !== null && price >= 0) product = { name: p.name, priceMinor: price, costMinor: cost };
    }

    return { ...v, currency, phone, zones, product };
  });

export type OnboardingInput = z.output<typeof onboardingSchema>;
