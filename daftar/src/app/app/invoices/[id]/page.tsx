import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { ArrowRight, Ban } from "lucide-react";
import { can, requireBusiness } from "@/server/context";
import { getInvoice } from "@/server/services/invoices";
import { listPublicLinks } from "@/server/services/public-pages";
import { getTemplates } from "@/server/services/messages";
import { buildInvoiceDocument } from "@/server/documents/build";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDate, formatDateTime } from "@/lib/format";
import { toDecimalString } from "@/lib/money";
import { renderTemplate } from "@/lib/whatsapp";
import { LINK_PLACEHOLDER } from "@/lib/validation/invoice";
import { DocumentPreview } from "../_components/document-preview";
import { DocumentToolbar } from "../_components/document-toolbar";
import { InvoiceVoidActions } from "../_components/invoice-actions";
import { InvoiceStatusBadge } from "../_components/invoice-status-badge";
import { PublicLinkPanel } from "../_components/public-link-panel";
import { ShareWhatsApp } from "../_components/share-whatsapp";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("invoices");
  return { title: t("title") };
}

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireBusiness("invoices.read");
  const inv = await getInvoice(ctx, id);
  if (!inv) notFound();
  const t = await getTranslations("invoices");
  const tw = await getTranslations("orders.whatsapp");
  const locale = await getLocale();
  const tz = ctx.business.timezone;
  const canWrite = can(ctx, "invoices.write");
  const issued = inv.status === "issued";
  const s = inv.snapshot;

  const [doc, links] = await Promise.all([
    buildInvoiceDocument(ctx.business.id, s, { voided: !issued, paid: inv.displayStatus === "paid", publicUrl: inv.publicUrl }),
    issued ? listPublicLinks(ctx, "invoice", inv.id) : Promise.resolve([]),
  ]);

  // WhatsApp "invoice" template in the customer's language; the link is filled in (or created) on click.
  let shareText: string | null = null;
  if (issued && (canWrite || inv.publicUrl)) {
    const templates = await getTemplates(ctx);
    const lang = inv.customerLanguage ?? ctx.business.locale;
    const tm = await getTranslations({ locale: lang, namespace: "invoices.whatsappText" });
    const amount = (minor: number) => toDecimalString(minor, s.currency);
    shareText = renderTemplate(templates.invoice[lang], {
      customer_name: s.customer.name ?? tm("customerFallback"),
      order_number: s.order.number,
      order_total: amount(s.amounts.totalMinor),
      paid_amount: amount(s.payments.paidMinor - s.payments.refundedMinor),
      remaining_amount: s.payments.outstandingMinor > 0 ? amount(s.payments.outstandingMinor) : null,
      delivery_date: s.order.deliveryDate ? formatDate(s.order.deliveryDate, lang, { style: "long" }) : null,
      delivery_time: s.order.deliverySlot,
      business_name: s.business.name,
      payment_link: s.paymentLink,
      invoice_link: inv.publicUrl ?? LINK_PLACEHOLDER,
      tracking_link: null,
    });
  }

  return (
    <div className="mx-auto max-w-6xl">
      <Link href="/app/invoices" className="mb-1 inline-flex min-h-11 items-center gap-1 text-sm text-muted hover:text-foreground print:hidden">
        <ArrowRight className="size-4 ltr:rotate-180" />
        {t("detail.back")}
      </Link>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3 print:hidden">
        <div className="min-w-0">
          <h1 className="flex flex-wrap items-center gap-2 text-xl font-bold sm:text-2xl">
            <span className="num">{inv.invoiceNumber}</span>
            <InvoiceStatusBadge status={inv.displayStatus} />
          </h1>
          <p className="mt-1 text-sm text-muted">
            {t("detail.issuedOn", { date: formatDate(inv.issueDate, locale, { style: "long" }) })}
            {" · "}
            {can(ctx, "orders.read") ? (
              <Link href={`/app/orders/${inv.orderId}`} className="text-primary hover:underline">
                {t("detail.order", { number: s.order.number })}
              </Link>
            ) : (
              t("detail.order", { number: s.order.number })
            )}
          </p>
        </div>
      </div>

      {!issued ? (
        <div role="status" className="mb-4 flex items-start gap-2 rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger-text print:hidden">
          <Ban className="mt-0.5 size-4 shrink-0" aria-hidden />
          <div>
            <p className="font-medium">{t("detail.voidedBanner", { date: inv.voidedAt ? formatDateTime(inv.voidedAt, locale, tz) : "" })}</p>
            {inv.voidReason ? <p>{t("detail.reason")}: {inv.voidReason}</p> : null}
            {inv.replacement ? (
              <Link href={`/app/invoices/${inv.replacement.id}`} className="mt-1 inline-flex min-h-11 items-center font-medium underline">
                {t("detail.reissued", { number: inv.replacement.invoiceNumber })}
              </Link>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="mb-5 flex flex-wrap items-center gap-2 print:hidden">
        <DocumentToolbar pdfHref={`/api/documents/invoice/${inv.id}`} printLabel={t("detail.print")} pdfLabel={t("detail.downloadPdf")} />
        {shareText ? (
          <ShareWhatsApp
            label={t("detail.whatsapp")}
            title={tw("templates.invoice")}
            phone={inv.customerPhone}
            text={shareText}
            link={{ type: "invoice", resourceId: inv.id, url: inv.publicUrl, canCreate: canWrite }}
            log={{ orderId: inv.orderId, templateKey: "invoice" }}
          />
        ) : null}
        {issued && canWrite ? <InvoiceVoidActions invoiceId={inv.id} /> : null}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0">
          <DocumentPreview css={doc.css} html={doc.html} label={t("document.invoice")} />
          <p className="mt-2 text-xs text-muted print:hidden">{t("detail.snapshotNote")}</p>
        </div>
        {issued ? (
          <Card className="h-fit print:hidden">
            <CardHeader>
              <CardTitle>{t("links.title")}</CardTitle>
              <CardDescription>{t("links.description")}</CardDescription>
            </CardHeader>
            <CardContent>
              <PublicLinkPanel
                type="invoice"
                resourceId={inv.id}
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
        ) : null}
      </div>
    </div>
  );
}
