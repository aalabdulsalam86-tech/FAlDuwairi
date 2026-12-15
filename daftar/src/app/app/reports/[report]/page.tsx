import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ChevronRight, Download, FileSpreadsheet, FileText, Printer } from "lucide-react";
import { can, requireBusiness } from "@/server/context";
import { buildReport, isReportKey, reportAccess, REPORTS } from "@/server/services/reports";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { FilterSelect } from "@/components/app/filter-select";
import { UpgradePrompt } from "@/components/app/upgrade-prompt";
import { DASHBOARD_PERIODS } from "@/lib/insights";
import { formatDateTime } from "@/lib/format";
import { PeriodPicker, type PeriodPickerLabels } from "../../dashboard/_components/period-picker";
import { ReportView } from "../_components/report-view";
import { REPORT_GROUPS, reportOptions, reportQuery } from "../_lib/options";

type SP = Record<string, string | string[] | undefined>;

export async function generateMetadata({ params }: { params: Promise<{ report: string }> }): Promise<Metadata> {
  const { report } = await params;
  const t = await getTranslations("reports");
  return { title: isReportKey(report) ? t(`list.${report}.title`) : t("title") };
}

export default async function ReportPage({ params, searchParams }: { params: Promise<{ report: string }>; searchParams: Promise<SP> }) {
  const { report } = await params;
  if (!isReportKey(report)) notFound();
  const sp = await searchParams;
  const ctx = await requireBusiness();
  const access = reportAccess(ctx, report);
  if (!access.ok && access.reason === "forbidden") redirect("/app/dashboard?denied=1");

  const t = await getTranslations("reports");
  const td = await getTranslations("dashboard");
  const back = (
    <Link href="/app/reports" className="mb-1 inline-flex min-h-11 items-center gap-1 text-sm text-muted hover:text-foreground">
      <ChevronRight className="size-4 ltr:rotate-180" aria-hidden />
      {t("back")}
    </Link>
  );

  if (!access.ok) {
    return (
      <div>
        <PageHeader back={back} title={t(`list.${report}.title`)} description={t(`list.${report}.description`)} />
        {access.reason === "plan" ? <UpgradePrompt feature={access.feature} canManageBilling={can(ctx, "billing.manage")} /> : null}
      </div>
    );
  }

  const def = REPORTS[report];
  const options = await reportOptions(ctx, report, sp);
  const doc = await buildReport(ctx, report, options);
  const query = reportQuery(sp);
  const exportHref = (format: "csv" | "xlsx" | "pdf") => `/api/reports/${report}?${reportQuery(sp, { format })}`;

  const pickerLabels: PeriodPickerLabels = {
    period: td("picker.period"),
    from: td("picker.from"),
    to: td("picker.to"),
    apply: td("picker.apply"),
    presets: Object.fromEntries(DASHBOARD_PERIODS.map((p) => [p, td(`periods.${p}`)])) as PeriodPickerLabels["presets"],
  };

  return (
    <div className="space-y-4">
      <PageHeader
        className="mb-0"
        back={back}
        title={doc.title}
        description={
          <>
            <span className="num">{doc.periodLabel}</span>
            <span className="num block text-xs">{t("generatedAt", { date: formatDateTime(doc.generatedAt, doc.locale, doc.timeZone) })}</span>
          </>
        }
      />

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-2">
          {def.period ? <PeriodPicker value={options.period.preset} from={options.period.from} to={options.period.to} labels={pickerLabels} /> : null}
          {def.grouping ? (
            <FilterSelect
              param="group"
              label={t("groupBy")}
              className="h-11"
              // Without ?group= the default grouping is selected (its option carries the empty value).
              options={REPORT_GROUPS.map((g) => ({ value: !sp.group && g === options.group ? "" : g, label: t(`groups.${g}`) }))}
            />
          ) : null}
        </div>
        <div role="group" aria-label={t("exportLabel")} className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <a href={exportHref("xlsx")} download>
              <FileSpreadsheet aria-hidden />
              <span className="sr-only">{t("downloadAs", { format: t("formats.xlsx") })}</span>
              <span aria-hidden>{t("formats.xlsx")}</span>
            </a>
          </Button>
          <Button asChild variant="outline">
            <a href={exportHref("csv")} download>
              <Download aria-hidden />
              <span className="sr-only">{t("downloadAs", { format: t("formats.csv") })}</span>
              <span aria-hidden>{t("formats.csv")}</span>
            </a>
          </Button>
          <Button asChild variant="outline">
            <a href={exportHref("pdf")}>
              <FileText aria-hidden />
              <span className="sr-only">{t("downloadAs", { format: t("formats.pdf") })}</span>
              <span aria-hidden>{t("formats.pdf")}</span>
            </a>
          </Button>
          <Button asChild variant="ghost">
            <Link href={`/app/reports/${report}/print${query ? `?${query}` : ""}`}>
              <Printer aria-hidden />
              {t("print")}
            </Link>
          </Button>
        </div>
      </div>

      <ReportView doc={doc} />
    </div>
  );
}
