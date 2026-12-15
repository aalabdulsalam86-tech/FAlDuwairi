import "server-only";
import { htmlToPdf } from "@/server/pdf";
import { logoDataUrl, qrSvg } from "./assets";
import { documentFontCss } from "./fonts";
import { pdfHtml, renderInvoice, renderQuotation } from "./render";
import type { InvoiceSnapshot, QuotationDocument, RenderedDocument } from "./types";

/** Renders documents with their QR code and logo, for pages, printing and PDF. */

export async function buildInvoiceDocument(
  businessId: string,
  snapshot: InvoiceSnapshot,
  state: { voided: boolean; paid: boolean; publicUrl: string | null },
): Promise<RenderedDocument> {
  const [qr, logo] = await Promise.all([
    snapshot.showQr && !state.voided ? qrSvg(state.publicUrl) : Promise.resolve(null),
    logoDataUrl(businessId, snapshot.business.logoPath),
  ]);
  return renderInvoice(snapshot, { voided: state.voided, paid: state.paid, qrSvg: qr, logoSrc: logo });
}

export async function buildQuotationDocument(
  businessId: string,
  document: QuotationDocument,
  publicUrl: string | null,
  showQr: boolean,
): Promise<RenderedDocument> {
  const [qr, logo] = await Promise.all([
    showQr ? qrSvg(publicUrl) : Promise.resolve(null),
    logoDataUrl(businessId, document.business.logoPath),
  ]);
  return renderQuotation(document, { qrSvg: qr, logoSrc: logo });
}

/** PDF bytes of a rendered document (fonts embedded; A4). */
export async function documentPdf(doc: RenderedDocument, title: string): Promise<Uint8Array> {
  return htmlToPdf(pdfHtml(doc, documentFontCss(), title), { format: "A4", margin: "12mm" });
}

/** Safe ASCII file name for Content-Disposition (document numbers are ASCII already). */
export function pdfFileName(number: string): string {
  return `${number.replace(/[^A-Za-z0-9._-]+/g, "-") || "document"}.pdf`;
}
