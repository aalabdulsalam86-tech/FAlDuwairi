import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { ArrowRight, CircleAlert } from "lucide-react";
import { can, requireBusiness } from "@/server/context";
import { getQuotation } from "@/server/services/quotations";
import { listPublicLinks } from "@/server/services/public-pages";
import { buildQuotationDocument } from "@/server/documents/build";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDate, formatDateTime } from "@/lib/format";
import { EDITABLE_QUOTATION_STATUSES } from "@/lib/validation/quotation";
import { LINK_PLACEHOLDER } from "@/lib/validation/invoice";
import { DocumentPreview } from "@/app/app/invoices/_components/document-preview";
import { DocumentToolbar } from "@/app/app/invoices/_components/document-toolbar";
import { PublicLinkPanel } from "@/app/app/invoices/_components/public-link-panel";
import { ShareWhatsApp } from "@/app/app/invoices/_components/share-whatsapp";
import { QuotationActions } from "../_components/quotation-actions";
import { QuotationStatusBadge } from "../_components/quotation-status-badge";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("quotations");
  return { title: t("title") };
}

export default async function QuotationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireBusiness("invoices.read");
  const quote = await getQuotation(ctx, id);
  if (!quote) notFound();
  const t = await getTranslations("quotations");
  const ti = await getTranslations("invoices");
  const locale = await getLocale();
  const tz = ctx.business.timezone;
  const q = quote.row;
  const status = quote.status;
  const canWrite = can(ctx, "invoices.write");
  const stored = q.status;
  const open = stored === "draft" || stored === "sent";

  const [doc, links] = await Promise.all([
    buildQuotationDocument(ctx.business.id, quote.document, quote.publicUrl, quote.showQr),
    listPublicLinks(ctx, "quotation", q.id),
  ]);

  // Share text in the business language; the customer link is created on click when missing.
  const tm = await getTranslations({ locale: ctx.business.locale, namespace: "quotations.whatsappText" });
  const tf = await getTranslations({ locale: ctx.business.locale, namespace: "invoices.whatsappText" });
  const shareText = tm("share", {
    name: q.customerName ?? tf("customerFallback"),
    number: q.quotationNumber,
    business: ctx.business.name,
    link: quote.publicUrl ?? LINK_PLACEHOLDER,
  });
  const shareable = status !== "converted" && status !== "expired";

  return (
    <div className="mx-auto max-w-6xl">
      <Link href="/app/quotations" className="mb-1 inline-flex min-h-11 items-center gap-1 text-sm text-muted hover:text-foreground print:hidden">
        <ArrowRight className="size-4 ltr:rotate-180" />
        {t("detail.back")}
      </Link>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3 print:hidden">
        <div className="min-w-0">
          <h1 className="flex flex-wrap items-center gap-2 text-xl font-bold sm:text-2xl">
            <span className="num">{q.quotationNumber}</span>
            <QuotationStatusBadge status={status} />
          </h1>
          <p className="mt-1 text-sm text-muted">
            {t("detail.createdOn", { date: formatDate(q.createdDate, locale, { style: "long" }) })}
            {q.decidedAt && q.decidedVia
              ? ` · ${t(q.decidedVia === "public_link" ? "detail.decidedByCustomer" : "detail.decidedByMerchant", {
                  date: formatDateTime(q.decidedAt, locale, tz),
                })}`
              : ""}
          </p>
          {q.convertedOrderId && can(ctx, "orders.read") ? (
            <Link href={`/app/orders/${q.convertedOrderId}`} className="mt-1 inline-flex min-h-11 items-center text-sm font-medium text-primary hover:underline">
              {t("detail.viewOrder")} {quote.convertedOrderNumber ? <span className="num ms-1">{quote.convertedOrderNumber}</span> : null}
            </Link>
          ) : null}
        </div>
      </div>

      {status === "expired" ? (
        <div role="status" className="mb-4 flex items-start gap-2 rounded-md border border-warning/30 bg-warning-soft px-3 py-2 text-sm text-warning-text print:hidden">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          {t("detail.expiredHint")}
        </div>
      ) : null}

      <div className="mb-5 flex flex-wrap items-center gap-2 print:hidden">
        {canWrite ? (
          <QuotationActions
            quotationId={q.id}
            canEdit={(EDITABLE_QUOTATION_STATUSES as readonly string[]).includes(stored)}
            canMarkSent={stored === "draft" && status !== "expired"}
            canDecide={open && status !== "expired"}
            canConvert={can(ctx, "orders.write") && stored !== "converted" && stored !== "declined"}
          />
        ) : null}
        <DocumentToolbar pdfHref={`/api/documents/quotation/${q.id}`} printLabel={t("detail.print")} pdfLabel={t("detail.downloadPdf")} />
        {shareable && (canWrite || quote.publicUrl) ? (
          <ShareWhatsApp
            label={t("detail.whatsapp")}
            title={t("detail.whatsapp")}
            phone={q.customerPhone}
            text={shareText}
            link={{ type: "quotation", resourceId: q.id, url: quote.publicUrl, canCreate: canWrite }}
          />
        ) : null}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0">
          <DocumentPreview css={doc.css} html={doc.html} label={ti("document.quotation")} />
        </div>
        <Card className="h-fit print:hidden">
          <CardHeader>
            <CardTitle>{ti("links.title")}</CardTitle>
            <CardDescription>{ti("links.description")}</CardDescription>
          </CardHeader>
          <CardContent>
            <PublicLinkPanel
              type="quotation"
              resourceId={q.id}
              canManage={canWrite}
              timezone={tz}
              links={links.map((l) => ({
                id: l.id,
                url: l.url,
                createdAt: l.createdAt.toISOString(),
                expiresAt: l.expiresAt?.toISOString() ?? null,
                lastAccessedAt: l.lastAccessedAt?.toISOString() ?? null,
              }))}
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
