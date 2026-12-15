import "server-only";
import type { Tx } from "@/server/db";
import { resolveEntitlements, hasFeature, type Entitlements, type SubscriptionStatus } from "@/lib/entitlements";
import { formatPhone } from "@/lib/phone";
import { DOC_LANGUAGES, DOC_THEMES, type DocBusiness, type DocLanguage, type DocTheme, type QuotationDocument, type QuotationStatus } from "./types";
import { quotationEffectiveStatus } from "./snapshot";

/**
 * Loaders shared by the signed-in services (inside tenantTx) and the public token pages (inside withSystem,
 * after the token has been resolved). They always filter by business id.
 */

export interface DocSettings {
  prefix: string;
  language: DocLanguage;
  theme: DocTheme;
  terms: string | null;
  footer: string | null;
  dueDays: number;
  paymentInstructions: string | null;
  showQr: boolean;
}

export async function loadDocSettings(tx: Tx, businessId: string): Promise<DocSettings> {
  const [s] = await tx<
    {
      invoicePrefix: string;
      invoiceLanguage: string;
      invoiceTheme: string;
      invoiceTerms: string | null;
      invoiceFooter: string | null;
      invoiceDueDays: number;
      paymentInstructions: string | null;
      showInvoiceQr: boolean;
    }[]
  >`select invoice_prefix, invoice_language, invoice_theme, invoice_terms, invoice_footer, invoice_due_days,
           payment_instructions, show_invoice_qr
    from app.business_settings where business_id = ${businessId}`;
  const language = (DOC_LANGUAGES as readonly string[]).includes(s?.invoiceLanguage ?? "") ? (s!.invoiceLanguage as DocLanguage) : "bilingual";
  const theme = (DOC_THEMES as readonly string[]).includes(s?.invoiceTheme ?? "") ? (s!.invoiceTheme as DocTheme) : "classic";
  const clean = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null);
  return {
    prefix: s?.invoicePrefix ?? "INV",
    language,
    theme,
    terms: clean(s?.invoiceTerms),
    footer: clean(s?.invoiceFooter),
    dueDays: s?.invoiceDueDays ?? 0,
    paymentInstructions: clean(s?.paymentInstructions),
    showQr: s?.showInvoiceQr ?? true,
  };
}

export interface BusinessRow {
  id: string;
  name: string;
  slug: string;
  phone: string | null;
  instagram: string | null;
  address: string | null;
  logoPath: string | null;
  currency: string;
  timezone: string;
  locale: "ar" | "en";
  status: "active" | "suspended";
  isDemo: boolean;
}

export async function loadBusiness(tx: Tx, businessId: string): Promise<BusinessRow | null> {
  const [b] = await tx<BusinessRow[]>`
    select id, name, slug, phone, instagram, address, logo_path, currency, timezone, locale, status, is_demo
    from app.businesses where id = ${businessId} and deleted_at is null`;
  return b ?? null;
}

/** Business block printed on documents. The logo is a branding feature. */
export function docBusiness(b: BusinessRow, ent: Entitlements): DocBusiness {
  return {
    name: b.name,
    logoPath: hasFeature(ent, "invoice_branding") ? b.logoPath : null,
    phone: b.phone ? formatPhone(b.phone) : null,
    instagram: b.instagram,
    address: b.address,
  };
}

/** Invoice themes other than "classic" are a plan feature. */
export function effectiveTheme(theme: DocTheme, ent: Entitlements): DocTheme {
  return hasFeature(ent, "invoice_themes") ? theme : "classic";
}

/**
 * Entitlements of a business without a signed-in member (public pages). Same data as
 * app.business_subscription(), which only answers members.
 */
export async function businessEntitlements(tx: Tx, businessId: string): Promise<Entitlements> {
  const [sub] = await tx<
    {
      planId: string | null;
      status: string | null;
      trialEndsAt: Date | null;
      currentPeriodEnd: Date | null;
      graceUntil: Date | null;
      limits: Record<string, number | null> | null;
      features: string[] | null;
      isDemo: boolean;
    }[]
  >`select s.plan_id, s.status, s.trial_ends_at, s.current_period_end, s.grace_until, p.limits, p.features, b.is_demo
    from app.businesses b
    left join app.subscriptions s on s.owner_id = b.owner_id and s.status in ('trialing', 'active', 'past_due')
    left join app.plans p on p.id = s.plan_id
    where b.id = ${businessId}
    order by s.created_at desc nulls last
    limit 1`;
  return resolveEntitlements(
    sub
      ? {
          planId: sub.planId,
          status: sub.status as SubscriptionStatus | null,
          trialEndsAt: sub.trialEndsAt,
          currentPeriodEnd: sub.currentPeriodEnd,
          graceUntil: sub.graceUntil,
          limits: sub.limits,
          features: sub.features,
          isDemo: sub.isDemo,
        }
      : null,
  );
}

export interface QuotationRow {
  id: string;
  quotationNumber: string;
  customerId: string | null;
  customerName: string | null;
  customerPhone: string | null;
  status: QuotationStatus;
  validUntil: string | null;
  notes: string | null;
  subtotalMinor: number;
  discountMinor: number;
  deliveryFeeMinor: number;
  totalMinor: number;
  convertedOrderId: string | null;
  createdAt: Date;
  createdDate: string;
  sentAt: Date | null;
  decidedAt: Date | null;
  decidedVia: "public_link" | "merchant" | null;
  items: { id: string; productId: string | null; name: string; quantity: number; unitPriceMinor: number; lineSubtotalMinor: number }[];
}

export async function loadQuotationRow(tx: Tx, businessId: string, quotationId: string, timezone: string): Promise<QuotationRow | null> {
  const [q] = await tx<Omit<QuotationRow, "items">[]>`
    select id, quotation_number, customer_id, customer_name, customer_phone, status, valid_until, notes,
           subtotal_minor, discount_minor, delivery_fee_minor, total_minor, converted_order_id, created_at,
           to_char(created_at at time zone ${timezone}, 'YYYY-MM-DD') as created_date, sent_at, decided_at, decided_via
    from app.quotations where id = ${quotationId} and business_id = ${businessId}`;
  if (!q) return null;
  const items = await tx<QuotationRow["items"]>`
    select id, product_id, name, quantity, unit_price_minor, line_subtotal_minor
    from app.quotation_items where quotation_id = ${quotationId} and business_id = ${businessId} order by sort, id`;
  return { ...q, items };
}

/** The printable quotation, with its effective status (sent + past validity = expired). */
export function quotationDocument(
  q: QuotationRow,
  b: BusinessRow,
  settings: DocSettings,
  ent: Entitlements,
  today: string,
): QuotationDocument {
  return {
    number: q.quotationNumber,
    date: q.createdDate,
    validUntil: q.validUntil,
    language: settings.language,
    theme: effectiveTheme(settings.theme, ent),
    currency: b.currency,
    business: docBusiness(b, ent),
    customer: { name: q.customerName, phone: q.customerPhone ? formatPhone(q.customerPhone) : null, addressAr: null, addressEn: null },
    items: q.items.map((i) => ({ name: i.name, options: null, quantity: i.quantity, unitPriceMinor: i.unitPriceMinor, lineTotalMinor: i.lineSubtotalMinor })),
    amounts: {
      subtotalMinor: q.subtotalMinor,
      discountMinor: q.discountMinor,
      deliveryFeeMinor: q.deliveryFeeMinor,
      taxMinor: 0,
      totalMinor: q.totalMinor,
    },
    notes: q.notes,
    terms: settings.terms,
    footer: settings.footer,
    status: quotationEffectiveStatus(q.status, q.validUntil, today),
  };
}
