import { addDaysIso } from "@/lib/finance/period";
import { formatAddress, type KuwaitAddress } from "@/lib/kuwait/areas";
import { formatPhone } from "@/lib/phone";
import type { PaymentStatus } from "@/lib/finance";
import type { DocBusiness, DocLanguage, DocTheme, InvoiceSnapshot, QuotationStatus } from "./types";

/** Pure helpers for document numbers, snapshots and statuses (unit-tested). */

export function invoiceNumber(prefix: string, year: number, seq: number): string {
  return `${prefix}-${year}-${String(seq).padStart(4, "0")}`;
}

export function quotationNumber(year: number, seq: number): string {
  return `Q-${year}-${String(seq).padStart(4, "0")}`;
}

export type InvoiceDisplayStatus = "issued" | "paid" | "void";

/** "paid" is derived from the order's live payment status; the stored status is only issued/void. */
export function invoiceDisplayStatus(status: string, orderPaymentStatus: string | null): InvoiceDisplayStatus {
  if (status === "void") return "void";
  return orderPaymentStatus === "paid" || orderPaymentStatus === "overpaid" ? "paid" : "issued";
}

/** A sent/draft quotation past its validity date counts as expired. */
export function quotationEffectiveStatus(status: QuotationStatus, validUntil: string | null, today: string): QuotationStatus {
  if ((status === "draft" || status === "sent") && validUntil && validUntil < today) return "expired";
  return status;
}

/** Customer may answer through the public link only while the quote is open. */
export function quotationOpenForDecision(status: QuotationStatus): boolean {
  return status === "sent" || status === "draft";
}

export interface SnapshotOrder {
  orderNumber: string;
  orderDate: string;
  deliveryDate: string | null;
  deliverySlot: string | null;
  fulfillment: "delivery" | "pickup" | "none";
  deliveryAddress: KuwaitAddress | null;
  customerName: string | null;
  customerPhone: string | null;
  paymentLink: string | null;
  subtotalMinor: number;
  discountMinor: number;
  deliveryFeeMinor: number;
  taxMinor: number;
  totalMinor: number;
  paidMinor: number;
  refundedMinor: number;
  outstandingMinor: number;
  paymentStatus: PaymentStatus;
  items: { name: string; options: string | null; quantity: number; unitPriceMinor: number; lineSubtotalMinor: number }[];
}

export interface SnapshotSettings {
  language: DocLanguage;
  theme: DocTheme;
  terms: string | null;
  footer: string | null;
  dueDays: number;
  paymentInstructions: string | null;
  showQr: boolean;
}

/**
 * The immutable content of an invoice. Only what the customer should see: no costs, profit,
 * internal notes, staff or gift details. Address without delivery instructions or map links.
 */
export function buildInvoiceSnapshot(args: {
  number: string;
  issueDate: string;
  currency: string;
  business: DocBusiness;
  order: SnapshotOrder;
  settings: SnapshotSettings;
}): InvoiceSnapshot {
  const { order: o, settings } = args;
  const address = o.fulfillment === "delivery" && o.deliveryAddress ? o.deliveryAddress : null;
  const publicAddress: KuwaitAddress | null = address ? { ...address, instructions: null, mapsUrl: null } : null;
  return {
    version: 1,
    number: args.number,
    issueDate: args.issueDate,
    dueDate: settings.dueDays > 0 ? addDaysIso(args.issueDate, settings.dueDays) : null,
    language: settings.language,
    theme: settings.theme,
    currency: args.currency,
    business: args.business,
    customer: {
      name: o.customerName,
      phone: o.customerPhone ? formatPhone(o.customerPhone) : null,
      addressAr: publicAddress ? formatAddress(publicAddress, "ar") || null : null,
      addressEn: publicAddress ? formatAddress(publicAddress, "en") || null : null,
    },
    order: {
      number: o.orderNumber,
      date: o.orderDate,
      deliveryDate: o.deliveryDate,
      deliverySlot: o.deliverySlot,
      fulfillment: o.fulfillment,
    },
    items: o.items.map((i) => ({
      name: i.name,
      options: i.options,
      quantity: i.quantity,
      unitPriceMinor: i.unitPriceMinor,
      lineTotalMinor: i.lineSubtotalMinor,
    })),
    amounts: {
      subtotalMinor: o.subtotalMinor,
      discountMinor: o.discountMinor,
      deliveryFeeMinor: o.deliveryFeeMinor,
      taxMinor: o.taxMinor,
      totalMinor: o.totalMinor,
    },
    payments: { paidMinor: o.paidMinor, refundedMinor: o.refundedMinor, outstandingMinor: o.outstandingMinor, status: o.paymentStatus },
    paymentInstructions: settings.paymentInstructions,
    paymentLink: o.paymentLink,
    terms: settings.terms,
    footer: settings.footer,
    showQr: settings.showQr,
  };
}
