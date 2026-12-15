import { getPublicQuotation, isTokenShape } from "@/server/services/public-pages";
import { buildQuotationDocument } from "@/server/documents/build";
import { errorResponse, guardPublic, pdfResponse } from "../../../_lib";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }): Promise<Response> {
  const { token } = await params;
  if (!isTokenShape(token)) return errorResponse(404);
  const limited = await guardPublic();
  if (limited) return limited;
  const q = await getPublicQuotation(token);
  if (!q) return errorResponse(404);
  const doc = await buildQuotationDocument(q.business.id, q.document, q.url, q.showQr);
  return pdfResponse(doc, q.document.number);
}
