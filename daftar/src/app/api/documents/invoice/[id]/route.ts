import { getInvoice } from "@/server/services/invoices";
import { buildInvoiceDocument } from "@/server/documents/build";
import { errorResponse, guardMember, pdfResponse } from "../../_lib";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  const ctx = await guardMember("invoices.read");
  if (ctx instanceof Response) return ctx;
  const inv = await getInvoice(ctx, id);
  if (!inv) return errorResponse(404);
  const doc = await buildInvoiceDocument(ctx.business.id, inv.snapshot, {
    voided: inv.status !== "issued",
    paid: inv.displayStatus === "paid",
    publicUrl: inv.publicUrl,
  });
  return pdfResponse(doc, inv.invoiceNumber);
}
