import type { PaymentStatus } from "@/lib/finance";

/** Shapes shared by the invoice/quotation services, the HTML templates and the pages. Type-only module. */

export type DocLanguage = "ar" | "en" | "bilingual";
export type DocTheme = "classic" | "minimal" | "bold";

export const DOC_LANGUAGES: readonly DocLanguage[] = ["ar", "en", "bilingual"];
export const DOC_THEMES: readonly DocTheme[] = ["classic", "minimal", "bold"];

export interface DocBusiness {
  name: string;
  /** Storage path of the logo at issue time (only with the invoice_branding feature). */
  logoPath: string | null;
  phone: string | null;
  instagram: string | null;
  address: string | null;
}

export interface DocParty {
  name: string | null;
  phone: string | null;
  addressAr: string | null;
  addressEn: string | null;
}

export interface DocItem {
  name: string;
  options: string | null;
  quantity: number;
  unitPriceMinor: number;
  lineTotalMinor: number;
}

export interface DocAmounts {
  subtotalMinor: number;
  discountMinor: number;
  deliveryFeeMinor: number;
  taxMinor: number;
  totalMinor: number;
}

/**
 * Everything printed on an invoice, frozen at issue time (app.invoices.snapshot; a DB trigger forbids
 * changes). Never contains costs, profit, internal notes or staff names.
 */
export interface InvoiceSnapshot {
  version: 1;
  number: string;
  issueDate: string;
  dueDate: string | null;
  language: DocLanguage;
  theme: DocTheme;
  currency: string;
  business: DocBusiness;
  customer: DocParty;
  order: {
    number: string;
    date: string;
    deliveryDate: string | null;
    deliverySlot: string | null;
    fulfillment: "delivery" | "pickup" | "none";
  };
  items: DocItem[];
  amounts: DocAmounts;
  /** Payment position on the issue date. The live "paid" status comes from the order. */
  payments: { paidMinor: number; refundedMinor: number; outstandingMinor: number; status: PaymentStatus };
  paymentInstructions: string | null;
  paymentLink: string | null;
  terms: string | null;
  footer: string | null;
  showQr: boolean;
}

export type QuotationStatus = "draft" | "sent" | "accepted" | "declined" | "expired" | "converted";

/** A quotation as printed (built live from the quotation row; quotes are editable until converted). */
export interface QuotationDocument {
  number: string;
  date: string;
  validUntil: string | null;
  language: DocLanguage;
  theme: DocTheme;
  currency: string;
  business: DocBusiness;
  customer: DocParty;
  items: DocItem[];
  amounts: DocAmounts;
  notes: string | null;
  terms: string | null;
  footer: string | null;
  status: QuotationStatus;
}

/** Rendered document: scoped CSS + body HTML (all user text escaped). */
export interface RenderedDocument {
  css: string;
  html: string;
  dir: "rtl" | "ltr";
  lang: "ar" | "en";
}
