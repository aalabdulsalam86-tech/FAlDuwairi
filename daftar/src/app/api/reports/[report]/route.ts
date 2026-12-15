import { NextResponse, type NextRequest } from "next/server";
import { getTranslations } from "next-intl/server";
import { getBusinessContext } from "@/server/context";
import { documentFontCss } from "@/server/documents/fonts";
import { htmlToPdf } from "@/server/pdf";
import { hit } from "@/server/rate-limit";
import { buildReport, isReportKey, reportAccess, reportFileName, reportToCsv, reportToHtml, reportToXlsx } from "@/server/services/reports";
import { formatDateTime } from "@/lib/format";
import { reportOptions, reportQuery } from "@/app/app/reports/_lib/options";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const FORMATS = ["csv", "xlsx", "pdf"] as const;
type Format = (typeof FORMATS)[number];

const CONTENT_TYPES: Record<Format, string> = {
  csv: "text/csv; charset=utf-8",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pdf: "application/pdf",
};

function error(code: string, status: number) {
  return NextResponse.json({ error: code }, { status, headers: { "Cache-Control": "private, no-store" } });
}

/**
 * Report export: GET /api/reports/<report>?format=csv|xlsx|pdf&period=&from=&to=&group=
 * Re-checks the session, the member's permissions and the plan; builds the same document the page shows.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ report: string }> }) {
  const { report } = await params;
  if (!isReportKey(report)) return error("not_found", 404);

  const ctx = await getBusinessContext();
  if (!ctx) return error("unauthenticated", 401);
  const access = reportAccess(ctx, report);
  if (!access.ok) return access.reason === "plan" ? error("plan_feature", 402) : error("forbidden", 403);

  const sp = request.nextUrl.searchParams;
  const format = sp.get("format");
  if (!FORMATS.includes(format as Format)) return error("invalid_format", 400);
  if (!(await hit(`report-export:${ctx.userId}`, 60, 600))) return error("rate_limited", 429);

  const query = Object.fromEntries(sp.entries());
  const options = await reportOptions(ctx, report, query);
  const doc = await buildReport(ctx, report, options);
  const fileName = (ext: Format) => reportFileName(doc, ext);
  const headers = (ext: Format) => ({
    "Content-Type": CONTENT_TYPES[ext],
    "Content-Disposition": `attachment; filename="${fileName(ext)}"`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  });

  if (format === "csv") return new Response(reportToCsv(doc), { headers: headers("csv") });
  if (format === "xlsx") return new Response(new Uint8Array(await reportToXlsx(doc)), { headers: headers("xlsx") });

  const t = await getTranslations({ locale: doc.locale, namespace: "reports" });
  const generated = t("generatedAt", { date: formatDateTime(doc.generatedAt, doc.locale, doc.timeZone) });
  try {
    const pdf = await htmlToPdf(reportToHtml(doc, documentFontCss(), generated), { format: "A4", margin: "12mm" });
    return new Response(new Uint8Array(pdf), { headers: headers("pdf") });
  } catch (cause) {
    // No Chromium available (e.g. local setup without PDF_CHROMIUM_PATH): fall back to the print view.
    console.error("report pdf failed", cause);
    const next = new URL(`/app/reports/${report}/print?${reportQuery(query, { pdf: "unavailable" })}`, request.nextUrl.origin);
    return NextResponse.redirect(next, 303);
  }
}
