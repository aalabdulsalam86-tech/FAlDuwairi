import { getQuotation } from "@/server/services/quotations";
import { buildQuotationDocument } from "@/server/documents/build";
import { errorResponse, guardMember, pdfResponse } from "../../_lib";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  const ctx = await guardMember("invoices.read");
  if (ctx instanceof Response) return ctx;
  const quote = await getQuotation(ctx, id);
  if (!quote) return errorResponse(404);
  const doc = await buildQuotationDocument(ctx.business.id, quote.document, quote.publicUrl, quote.showQr);
  return pdfResponse(doc, quote.row.quotationNumber);
}
