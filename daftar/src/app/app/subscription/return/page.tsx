import type { Metadata } from "next";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { CheckCircle2, Clock, XCircle } from "lucide-react";
import { requireBusiness } from "@/server/context";
import { getCheckoutForOwner } from "@/server/services/billing";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Money } from "@/components/app/money";
import { AutoRefresh } from "../_components/auto-refresh";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("subscription.return");
  return { title: t("title") };
}

/**
 * Where the payment provider sends the owner back. It NEVER marks anything as paid: it only reads the
 * checkout from the database, which changes when the verified webhook arrives.
 */
export default async function CheckoutReturnPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const ctx = await requireBusiness("billing.manage");
  const t = await getTranslations("subscription.return");
  const locale = await getLocale();
  const id = typeof sp.checkout === "string" ? sp.checkout : "";
  const checkout = id ? await getCheckoutForOwner(ctx.userId, { id }) : null;
  const back = (
    <Button asChild variant="outline">
      <Link href="/app/subscription">{t("back")}</Link>
    </Button>
  );

  if (!checkout) {
    return (
      <Card className="mx-auto max-w-lg">
        <EmptyState icon={<XCircle />} title={t("notFound")} action={back} />
      </Card>
    );
  }
  const plan = locale === "ar" ? checkout.planNameAr : checkout.planNameEn;
  return (
    <Card className="mx-auto max-w-lg" aria-live="polite">
      {checkout.status === "paid" ? (
        <EmptyState
          icon={<CheckCircle2 />}
          title={t("paid")}
          description={t("paidBody", { plan, number: checkout.invoiceNumber ?? "—" })}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              {checkout.invoiceId ? (
                <Button asChild>
                  <Link href={`/billing/invoices/${checkout.invoiceId}`}>{t("viewInvoice")}</Link>
                </Button>
              ) : null}
              {back}
            </div>
          }
        />
      ) : checkout.status === "open" ? (
        <>
          <AutoRefresh />
          <EmptyState
            icon={<Clock className="animate-pulse" />}
            title={t("confirming")}
            description={t("confirmingHint")}
            action={
              <div className="flex flex-col items-center gap-3">
                <p className="text-sm">
                  {plan} · <Money minor={checkout.totalMinor} currency={checkout.currency} locale={locale} />
                </p>
                {back}
              </div>
            }
          />
        </>
      ) : (
        <EmptyState
          icon={<XCircle />}
          title={checkout.status === "failed" ? t("failed") : t("closed")}
          description={checkout.status === "failed" ? t("failedBody") : t("closedBody")}
          action={
            <Button asChild>
              <Link href="/app/subscription">{t("tryAgain")}</Link>
            </Button>
          }
        />
      )}
    </Card>
  );
}
