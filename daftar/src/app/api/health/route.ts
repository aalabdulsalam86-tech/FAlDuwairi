import { withSystem } from "@/server/db";

export const dynamic = "force-dynamic";

/** Uptime check: 200 when the app can reach the database, 503 otherwise. Reveals nothing else. */
export async function GET(): Promise<Response> {
  const started = Date.now();
  try {
    await withSystem((tx) => tx`select 1`);
    return Response.json({ ok: true, dbMs: Date.now() - started }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ ok: false }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
