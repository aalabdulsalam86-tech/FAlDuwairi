import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { getSessionUser } from "@/server/auth";
import { getInvoiceForOwner } from "@/server/services/billing";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Money } from "@/components/app/money";
import { Wordmark } from "@/components/shell/logo";
import { formatDate } from "@/lib/format";
import { PrintButton } from "./_components/print-button";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("subscription.invoice");
  return { title: t("pageTitle"), robots: { index: false, follow: false } };
}

/** Printable Daftar subscription invoice (System A). Visible only to the account owner it was issued to. */
export default async function SubscriptionInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getSessionUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/billing/invoices/${id}`)}`);
  const invoice = await getInvoiceForOwner(user.id, id);
  if (!invoice) notFound();
  const t = await getTranslations("subscription.invoice");
  const ts = await getTranslations("subscription");
  const locale = await getLocale();
  const plan = locale === "ar" ? invoice.planNameAr : invoice.planNameEn;
  const total = invoice.amountMinor - invoice.discountMinor;

  return (
    <main className="mx-auto max-w-3xl px-4 py-6 print:max-w-none print:p-0">
      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2">
        <Button asChild variant="outline">
          <Link href="/app/subscription">{t("back")}</Link>
        </Button>
        <PrintButton />
      </div>
      <article className="rounded-lg border border-border bg-surface p-6 sm:p-8 print:border-0 print:p-0">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5">
          <div>
            <Wordmark locale={locale} />
            <p className="mt-2 text-sm text-muted">{t("issuer")}</p>
          </div>
          <div className="text-end">
            <h1 className="text-xl font-bold">{t("title")}</h1>
            <p className="num mt-1 font-medium">{invoice.number}</p>
            <Badge tone={invoice.status === "paid" ? "success" : "neutral"} className="mt-2">
              {ts(`history.statuses.${invoice.status}`)}
            </Badge>
          </div>
        </header>

        <dl className="grid gap-4 py-5 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-muted">{t("billedTo")}</dt>
            <dd className="mt-1 font-medium">{invoice.ownerName ?? invoice.ownerEmail}</dd>
            {invoice.ownerName ? <dd className="ltr text-muted">{invoice.ownerEmail}</dd> : null}
          </div>
          <div>
            <dt className="text-muted">{t("issuedOn")}</dt>
            <dd className="mt-1">{formatDate(invoice.createdAt, locale, { style: "long" })}</dd>
            {invoice.paidAt ? (
              <>
                <dt className="mt-2 text-muted">{t("paidOn")}</dt>
                <dd className="mt-1">{formatDate(invoice.paidAt, locale, { style: "long" })}</dd>
              </>
            ) : null}
          </div>
        </dl>

        <table className="w-full text-sm">
          <thead className="border-y border-border text-xs text-muted">
            <tr>
              <th scope="col" className="py-2 text-start font-medium">{t("item")}</th>
              <th scope="col" className="py-2 text-end font-medium">{t("amount")}</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-border">
              <td className="py-3">
                <p className="font-medium">{t("line", { plan, interval: ts(`interval.${invoice.billingInterval}`) })}</p>
                <p className="text-xs text-muted">
                  {t("period", {
                    from: formatDate(invoice.periodStart, locale),
                    to: formatDate(invoice.periodEnd, locale),
                  })}
                </p>
              </td>
              <td className="py-3 text-end">
                <Money minor={invoice.amountMinor} currency={invoice.currency} locale={locale} />
              </td>
            </tr>
          </tbody>
          <tfoot>
            {invoice.discountMinor > 0 ? (
              <tr>
                <td className="pt-3 text-muted">{t("discount")}</td>
                <td className="pt-3 text-end">
                  <Money minor={-invoice.discountMinor} currency={invoice.currency} locale={locale} />
                </td>
              </tr>
            ) : null}
            <tr>
              <td className="pt-3 font-semibold">{t("total")}</td>
              <td className="pt-3 text-end text-lg font-bold">
                <Money minor={total} currency={invoice.currency} locale={locale} />
              </td>
            </tr>
          </tfoot>
        </table>

        <footer className="mt-6 flex flex-col gap-1 border-t border-border pt-4 text-xs text-muted">
          {invoice.transactionId ? (
            <p>
              {t("reference")}: <span className="num ltr">{invoice.transactionId}</span>
            </p>
          ) : null}
          <p>{invoice.provider === "sandbox" ? t("sandboxNote") : t("note")}</p>
        </footer>
      </article>
    </main>
  );
}
