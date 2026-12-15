import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  buildInvoiceSnapshot,
  invoiceDisplayStatus,
  invoiceNumber,
  quotationEffectiveStatus,
  quotationNumber,
  type SnapshotOrder,
} from "@/server/documents/snapshot";
import { docMoney, escapeHtml, renderInvoice, renderQuotation } from "@/server/documents/render";
import type { QuotationDocument } from "@/server/documents/types";
import { deriveToken, isTokenShape } from "@/server/services/public-pages";
import { linkExpirySchema, voidReasonSchema } from "@/lib/validation/invoice";
import { quotationInputSchema } from "@/lib/validation/quotation";

const business = { name: "روز للحلويات", logoPath: null, phone: "+965 3000 0001", instagram: "rose.sweets", address: null };

const order: SnapshotOrder = {
  orderNumber: "RD-2026-0247",
  orderDate: "2026-12-10",
  deliveryDate: "2026-12-12",
  deliverySlot: "16:00-18:00",
  fulfillment: "delivery",
  deliveryAddress: {
    governorate: "hawalli",
    area: "salmiya",
    block: "10",
    street: "5",
    avenue: null,
    building: "12",
    floor: null,
    apartment: null,
    instructions: "SECRET gate code 1234",
    mapsUrl: "https://maps.example/secret",
  } as unknown as SnapshotOrder["deliveryAddress"],
  customerName: "سارة <script>alert(1)</script>",
  customerPhone: "+96530001234",
  paymentLink: "https://pay.example/abc",
  subtotalMinor: 37000,
  discountMinor: 1000,
  deliveryFeeMinor: 2000,
  taxMinor: 0,
  totalMinor: 38000,
  paidMinor: 10000,
  refundedMinor: 0,
  outstandingMinor: 28000,
  paymentStatus: "partially_paid",
  items: [{ name: "كيكة شوكولاتة", options: null, quantity: 2, unitPriceMinor: 18500, lineSubtotalMinor: 37000 }],
};

const settings = {
  language: "bilingual" as const,
  theme: "classic" as const,
  terms: null,
  footer: null,
  dueDays: 3,
  paymentInstructions: null,
  showQr: true,
};

describe("document numbers", () => {
  it("pads the yearly sequence to four digits", () => {
    expect(invoiceNumber("INV", 2026, 7)).toBe("INV-2026-0007");
    expect(invoiceNumber("RS", 2027, 12345)).toBe("RS-2027-12345");
    expect(quotationNumber(2026, 1)).toBe("Q-2026-0001");
  });
});

describe("statuses", () => {
  it("derives paid from the order's live payment status", () => {
    expect(invoiceDisplayStatus("issued", "paid")).toBe("paid");
    expect(invoiceDisplayStatus("issued", "overpaid")).toBe("paid");
    expect(invoiceDisplayStatus("issued", "partially_paid")).toBe("issued");
    expect(invoiceDisplayStatus("void", "paid")).toBe("void");
  });

  it("expires open quotations after their validity date", () => {
    expect(quotationEffectiveStatus("sent", "2026-12-01", "2026-12-02")).toBe("expired");
    expect(quotationEffectiveStatus("draft", "2026-12-02", "2026-12-02")).toBe("draft");
    expect(quotationEffectiveStatus("accepted", "2026-12-01", "2026-12-20")).toBe("accepted");
    expect(quotationEffectiveStatus("sent", null, "2030-01-01")).toBe("sent");
  });
});

describe("invoice snapshot", () => {
  const snap = buildInvoiceSnapshot({ number: "INV-2026-0001", issueDate: "2026-12-15", currency: "KWD", business, order, settings });

  it("keeps only customer-facing data", () => {
    const json = JSON.stringify(snap);
    expect(json).not.toContain("SECRET");
    expect(json).not.toContain("maps.example");
    expect(json).not.toMatch(/cost|profit|internal/i);
    expect(snap.items[0]).toEqual({ name: "كيكة شوكولاتة", options: null, quantity: 2, unitPriceMinor: 18500, lineTotalMinor: 37000 });
    expect(snap.amounts.totalMinor).toBe(38000);
    expect(snap.payments.outstandingMinor).toBe(28000);
  });

  it("sets the due date from the payment terms", () => {
    expect(snap.dueDate).toBe("2026-12-18");
    const noDue = buildInvoiceSnapshot({ number: "X", issueDate: "2026-12-15", currency: "KWD", business, order, settings: { ...settings, dueDays: 0 } });
    expect(noDue.dueDate).toBeNull();
  });

  it("drops the address for pickup orders", () => {
    const pickup = buildInvoiceSnapshot({ number: "X", issueDate: "2026-12-15", currency: "KWD", business, order: { ...order, fulfillment: "pickup" }, settings });
    expect(pickup.customer.addressAr).toBeNull();
    expect(pickup.customer.addressEn).toBeNull();
  });

  it("renders escaped, bilingual HTML with Latin-digit KWD amounts", () => {
    const doc = renderInvoice(snap, { voided: false, paid: false, qrSvg: null, logoSrc: null });
    expect(doc.html).not.toContain("<script>");
    expect(doc.html).toContain("&lt;script&gt;");
    expect(doc.html).toContain("فاتورة");
    expect(doc.html).toContain("Invoice");
    expect(doc.html).toContain("38.000");
    expect(doc.html).not.toMatch(/[٠-٩]/);
    expect(doc.html).toContain("https://pay.example/abc");
    expect(doc.dir).toBe("rtl");
  });

  it("hides the payment link and stamps voided invoices", () => {
    const doc = renderInvoice({ ...snap, language: "en" }, { voided: true, paid: false, qrSvg: null, logoSrc: null });
    expect(doc.html).not.toContain("https://pay.example/abc");
    expect(doc.html).toContain("VOID");
    expect(doc.dir).toBe("ltr");
  });
});

describe("document helpers", () => {
  it("escapes HTML special characters", () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
    expect(escapeHtml(null)).toBe("");
  });

  it("formats KWD with three decimals", () => {
    expect(docMoney(1250, "KWD", "en")).toContain("1.250");
    expect(docMoney(1250, "KWD", "ar")).toContain("1.250");
  });

  it("renders a quotation with its status stamp", () => {
    const q: QuotationDocument = {
      number: "Q-2026-0001",
      date: "2026-12-15",
      validUntil: "2026-12-22",
      language: "ar",
      theme: "minimal",
      currency: "KWD",
      business,
      customer: { name: "سارة", phone: null, addressAr: null, addressEn: null },
      items: [{ name: "صينية", options: null, quantity: 1, unitPriceMinor: 25000, lineTotalMinor: 25000 }],
      amounts: { subtotalMinor: 25000, discountMinor: 0, deliveryFeeMinor: 0, taxMinor: 0, totalMinor: 25000 },
      notes: null,
      terms: null,
      footer: null,
      status: "accepted",
    };
    const doc = renderQuotation(q, { qrSvg: null, logoSrc: null });
    expect(doc.html).toContain("Q-2026-0001");
    expect(doc.html).toContain("25.000");
    expect(doc.html).toContain("ddoc-stamp");
  });
});

describe("public link tokens", () => {
  it("are 43-character URL-safe strings, stable per link and key", () => {
    const a = deriveToken("invoice", "1b7c3e7e-1111-4222-8333-944455556666", "k1");
    expect(isTokenShape(a)).toBe(true);
    expect(deriveToken("invoice", "1b7c3e7e-1111-4222-8333-944455556666", "k1")).toBe(a);
    expect(deriveToken("invoice", "1b7c3e7e-1111-4222-8333-944455556666", "k2")).not.toBe(a);
    expect(deriveToken("order", "1b7c3e7e-1111-4222-8333-944455556666", "k1")).not.toBe(a);
    // Only the SHA-256 hash is stored; it never equals the token itself.
    expect(createHash("sha256").update(a).digest("hex")).not.toContain(a);
  });

  it("rejects malformed tokens before any lookup", () => {
    expect(isTokenShape("short")).toBe(false);
    expect(isTokenShape(`${"a".repeat(42)}/`)).toBe(false);
    expect(isTokenShape(undefined)).toBe(false);
  });
});

describe("validation", () => {
  it("parses link expiry options", () => {
    expect(linkExpirySchema.parse("never")).toBeNull();
    expect(linkExpirySchema.parse("30")).toBe(30);
    expect(linkExpirySchema.safeParse("365").success).toBe(false);
  });

  it("requires a void reason", () => {
    expect(voidReasonSchema.safeParse("  ").success).toBe(false);
    expect(voidReasonSchema.parse(" خطأ في السعر ")).toBe("خطأ في السعر");
  });

  it("parses quotation money as integer minor units", () => {
    const r = quotationInputSchema("KWD").safeParse({
      items: [{ name: "صينية", quantity: "2", unitPrice: "12.500" }],
      discount: "1",
      deliveryFee: "",
      validUntil: "2026-12-31",
    });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.items[0]!.unitPrice).toBe(12500);
      expect(r.data.discount).toBe(1000);
      expect(r.data.deliveryFee).toBeNull();
    }
    expect(quotationInputSchema("KWD").safeParse({ items: [] }).success).toBe(false);
  });
});
