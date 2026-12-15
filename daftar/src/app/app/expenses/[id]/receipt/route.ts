import { assertBusiness } from "@/server/context";
import { toAppError } from "@/server/errors";
import { receiptUrl } from "@/server/services/expenses";

export const dynamic = "force-dynamic";

/** Opens an expense receipt: permission check, then a redirect to a 2-minute signed URL (the bucket is private). */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let url: string | null;
  try {
    const ctx = await assertBusiness("expenses.read");
    url = await receiptUrl(ctx, id);
  } catch (error) {
    const code = toAppError(error).code;
    return new Response(code, { status: code === "unauthenticated" ? 401 : 403 });
  }
  if (!url) return new Response("not_found", { status: 404 });
  return new Response(null, { status: 302, headers: { Location: url, "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
}
