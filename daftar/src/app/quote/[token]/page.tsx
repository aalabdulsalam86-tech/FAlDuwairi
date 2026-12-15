import type { Metadata } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { getPublicQuotation, isTokenShape } from "@/server/services/public-pages";
import { buildQuotationDocument } from "@/server/documents/build";
import { Card, CardContent } from "@/components/ui/card";
import { formatDateTime } from "@/lib/format";
import { DocumentPreview } from "@/app/app/invoices/_components/document-preview";
import { DocumentToolbar } from "@/app/app/invoices/_components/document-toolbar";
import { PublicShell, TooManyRequests, publicRateOk } from "@/app/invoice/[token]/_components/public-shell";
import { DecisionButtons } from "./_components/decision-buttons";

export const dynamic = "force-dynamic";

const load = cache(async (token: string) => {
  if (!isTokenShape(token)) return { state: "missing" as const };
  if (!(await publicRateOk("quote"))) return { state: "limited" as const };
  const data = await getPublicQuotation(token);
  return data ? { state: "ok" as const, data } : { state: "missing" as const };
});

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params;
  const t = await getTranslations("publicPages.quote");
  const r = await load(token);
  return {
    title: r.state === "ok" ? t("title", { number: r.data.document.number }) : undefined,
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
}

export default async function PublicQuotePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const r = await load(token);
  if (r.state === "limited") return <TooManyRequests />;
  if (r.state === "missing") notFound();
  const q = r.data;
  const t = await getTranslations("publicPages.quote");
  const locale = await getLocale();
  const business = q.business.name;
  const date = q.decidedAt ? formatDateTime(q.decidedAt, locale, q.business.timezone) : "";
  const doc = await buildQuotationDocument(q.business.id, q.document, q.url, q.showQr);

  let message: string | null = null;
  if (q.status === "accepted") message = t("accepted", { date, business });
  else if (q.status === "declined") message = t("declined", { date });
  else if (q.status === "expired") message = t("expired", { business });
  else if (q.status === "converted") message = t("converted");
  else if (!q.canDecide) message = t("unavailable");

  return (
    <PublicShell business={q.business}>
      <h1 className="sr-only">{t("title", { number: q.document.number })}</h1>
      <Card className="mb-4 print:hidden">
        <CardContent className="flex flex-col gap-3 pt-5">
          {q.canDecide ? (
            <>
              <p className="font-semibold">{t("question")}</p>
              <DecisionButtons token={token} businessName={business} />
            </>
          ) : (
            <p role="status" className="text-sm">
              {message}
            </p>
          )}
        </CardContent>
      </Card>
      <div className="mb-4 flex flex-wrap gap-2 print:hidden">
        <DocumentToolbar pdfHref={`/api/documents/public/quote/${token}`} printLabel={t("print")} pdfLabel={t("downloadPdf")} />
      </div>
      <DocumentPreview css={doc.css} html={doc.html} label={t("title", { number: q.document.number })} />
    </PublicShell>
  );
}
