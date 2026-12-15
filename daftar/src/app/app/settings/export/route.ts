import { getSessionUser } from "@/server/auth";
import { can, getBusinessContext } from "@/server/context";
import { toAppError } from "@/server/errors";
import { buildBusinessExport } from "@/server/services/account";

export const dynamic = "force-dynamic";

/** Downloads the current business's data as one ZIP (CSV + JSON). Auth and permission are checked here again. */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return new Response("Unauthorized", { status: 401, headers: { "Cache-Control": "no-store" } });
  const ctx = await getBusinessContext();
  if (!ctx || !can(ctx, "data.export")) return new Response("Forbidden", { status: 403, headers: { "Cache-Control": "no-store" } });
  try {
    const { fileName, bytes } = await buildBusinessExport(ctx);
    return new Response(bytes, {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${fileName}"`,
        "Content-Length": String(bytes.byteLength),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    const appError = toAppError(error);
    const status = appError.code === "rate_limited" ? 429 : appError.code === "forbidden" || appError.code === "plan_feature" ? 403 : 500;
    if (status === 500) console.error("[daftar] export failed", error);
    return new Response(appError.code, { status, headers: { "Cache-Control": "no-store" } });
  }
}
