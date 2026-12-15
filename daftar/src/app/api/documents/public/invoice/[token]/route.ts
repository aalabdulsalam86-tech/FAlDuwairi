import { getPublicInvoice, isTokenShape } from "@/server/services/public-pages";
import { buildInvoiceDocument } from "@/server/documents/build";
import { errorResponse, guardPublic, pdfResponse } from "../../../_lib";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }): Promise<Response> {
  const { token } = await params;
  if (!isTokenShape(token)) return errorResponse(404);
  const limited = await guardPublic();
  if (limited) return limited;
  const inv = await getPublicInvoice(token);
  if (!inv) return errorResponse(404);
  const doc = await buildInvoiceDocument(inv.business.id, inv.snapshot, { voided: inv.voided, paid: inv.paid, publicUrl: inv.url });
  return pdfResponse(doc, inv.snapshot.number);
}
