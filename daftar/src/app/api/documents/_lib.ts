import "server-only";
import { can, getBusinessContext, type BusinessContext, type Permission } from "@/server/context";
import { clientIp, hit } from "@/server/rate-limit";
import { documentPdf, pdfFileName } from "@/server/documents/build";
import type { RenderedDocument } from "@/server/documents/types";

const NO_STORE = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" };

export function errorResponse(status: 401 | 403 | 404 | 429 | 500): Response {
  return new Response(null, { status, headers: NO_STORE });
}

/** Signed-in route guard: business context, permission and a per-user limit (PDF rendering is costly). */
export async function guardMember(permission: Permission): Promise<BusinessContext | Response> {
  const ctx = await getBusinessContext();
  if (!ctx) return errorResponse(401);
  if (!can(ctx, permission)) return errorResponse(403);
  if (!(await hit(`pdf:user:${ctx.userId}`, 20, 60))) return errorResponse(429);
  return ctx;
}

/** Public route guard: per-IP limit. */
export async function guardPublic(): Promise<Response | null> {
  return (await hit(`pub:pdf:${await clientIp()}`, 10, 60)) ? null : errorResponse(429);
}

export async function pdfResponse(doc: RenderedDocument, number: string): Promise<Response> {
  try {
    const bytes = await documentPdf(doc, number);
    return new Response(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/pdf" }), {
      headers: {
        ...NO_STORE,
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${pdfFileName(number)}"`,
      },
    });
  } catch (error) {
    console.error("[daftar] pdf rendering failed", error);
    return errorResponse(500);
  }
}
