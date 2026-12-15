import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ChevronRight } from "lucide-react";
import { requireBusiness } from "@/server/context";
import { buildReport, isReportKey, reportAccess } from "@/server/services/reports";
import { formatDateTime } from "@/lib/format";
import { ReportView } from "../../_components/report-view";
import { reportOptions, reportQuery } from "../../_lib/options";
import { PrintButton } from "../../_components/print-button";

type SP = Record<string, string | string[] | undefined>;

export async function generateMetadata({ params }: { params: Promise<{ report: string }> }): Promise<Metadata> {
  const { report } = await params;
  const t = await getTranslations("reports");
  return { title: isReportKey(report) ? t(`list.${report}.title`) : t("title") };
}

/**
 * Print view (also the PDF fallback when headless Chromium is not available): only the report is printed;
 * the browser's "Save as PDF" turns it into a file with correct Arabic shaping.
 */
export default async function ReportPrintPage({ params, searchParams }: { params: Promise<{ report: string }>; searchParams: Promise<SP> }) {
  const { report } = await params;
  if (!isReportKey(report)) notFound();
  const sp = await searchParams;
  const ctx = await requireBusiness();
  const access = reportAccess(ctx, report);
  if (!access.ok) redirect(access.reason === "forbidden" ? "/app/dashboard?denied=1" : `/app/reports/${report}`);

  const t = await getTranslations("reports");
  const doc = await buildReport(ctx, report, await reportOptions(ctx, report, sp));
  const query = reportQuery(sp);

  return (
    <div>
      {/* Print only the report, whatever the app shell around it. */}
      <style>{`@media print {
  @page { size: A4; margin: 12mm; }
  body * { visibility: hidden !important; }
  #report-print, #report-print * { visibility: visible !important; }
  #report-print { position: absolute; inset-inline: 0; top: 0; }
}`}</style>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link
          href={`/app/reports/${report}${query ? `?${query}` : ""}`}
          className="inline-flex min-h-11 items-center gap-1 text-sm text-muted hover:text-foreground"
        >
          <ChevronRight className="size-4 ltr:rotate-180" aria-hidden />
          {doc.title}
        </Link>
        <PrintButton label={t("print")} auto />
      </div>
      {sp.pdf === "unavailable" ? (
        <p role="status" className="mb-4 rounded-md border border-border bg-surface-2 px-3 py-2 text-sm print:hidden">
          {t("errors.pdfUnavailable")} {t("printHint")}
        </p>
      ) : (
        <p className="mb-4 text-sm text-muted print:hidden">{t("printHint")}</p>
      )}
      <article id="report-print" className="bg-surface">
        <header className="mb-4 flex flex-wrap items-end justify-between gap-2 border-b-2 border-primary pb-3">
          <div>
            <p className="text-sm text-muted">{doc.businessName}</p>
            <h1 className="text-xl font-bold">{doc.title}</h1>
            <p className="num text-sm">{doc.periodLabel}</p>
          </div>
          <p className="num text-xs text-muted">{t("generatedAt", { date: formatDateTime(doc.generatedAt, doc.locale, doc.timeZone) })}</p>
        </header>
        <ReportView doc={doc} printable />
      </article>
    </div>
  );
}
