import type { Metadata } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Ban } from "lucide-react";
import { getPublicInvoice, isTokenShape } from "@/server/services/public-pages";
import { buildInvoiceDocument } from "@/server/documents/build";
import { DocumentPreview } from "@/app/app/invoices/_components/document-preview";
import { DocumentToolbar } from "@/app/app/invoices/_components/document-toolbar";
import { PublicShell, TooManyRequests, publicRateOk } from "./_components/public-shell";

export const dynamic = "force-dynamic";

const load = cache(async (token: string) => {
  if (!isTokenShape(token)) return { state: "missing" as const };
  if (!(await publicRateOk("invoice"))) return { state: "limited" as const };
  const data = await getPublicInvoice(token);
  return data ? { state: "ok" as const, data } : { state: "missing" as const };
});

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params;
  const t = await getTranslations("publicPages.invoice");
  const r = await load(token);
  return {
    title: r.state === "ok" ? t("title", { number: r.data.snapshot.number }) : undefined,
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
}

export default async function PublicInvoicePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const r = await load(token);
  if (r.state === "limited") return <TooManyRequests />;
  if (r.state === "missing") notFound();
  const { business, snapshot, voided, paid, url } = r.data;
  const t = await getTranslations("publicPages.invoice");
  const doc = await buildInvoiceDocument(business.id, snapshot, { voided, paid, publicUrl: url });
  return (
    <PublicShell business={business}>
      <h1 className="sr-only">{t("title", { number: snapshot.number })}</h1>
      {voided ? (
        <div role="status" className="mb-4 flex items-center gap-2 rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger-text print:hidden">
          <Ban className="size-4 shrink-0" aria-hidden />
          {t("voidBanner")}
        </div>
      ) : null}
      <div className="mb-4 flex flex-wrap gap-2 print:hidden">
        <DocumentToolbar pdfHref={`/api/documents/public/invoice/${token}`} printLabel={t("print")} pdfLabel={t("downloadPdf")} />
      </div>
      <DocumentPreview css={doc.css} html={doc.html} label={t("title", { number: snapshot.number })} />
    </PublicShell>
  );
}
