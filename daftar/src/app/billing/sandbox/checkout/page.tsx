import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { FlaskConical } from "lucide-react";
import { getSessionUser } from "@/server/auth";
import { activeProvider } from "@/server/billing";
import { getCheckoutForOwner } from "@/server/services/billing";
import { Card, CardContent } from "@/components/ui/card";
import { Money } from "@/components/app/money";
import { Wordmark } from "@/components/shell/logo";
import { SandboxButtons } from "./_components/sandbox-buttons";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("subscription.sandbox");
  return { title: t("title"), robots: { index: false, follow: false } };
}

/**
 * Stand-in for a payment provider's hosted page while BILLING_PROVIDER=sandbox. No card fields, no money.
 * Pay / Fail send a signed webhook through the same pipeline as a real provider.
 */
export default async function SandboxCheckoutPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const provider = activeProvider();
  if (provider.name !== "sandbox" || !provider.enabled) notFound();
  const sp = await searchParams;
  const ref = typeof sp.ref === "string" && /^sbx_[0-9a-f]{32}$/.test(sp.ref) ? sp.ref : null;
  if (!ref) notFound();
  const user = await getSessionUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/billing/sandbox/checkout?ref=${ref}`)}`);
  const checkout = await getCheckoutForOwner(user.id, { reference: ref });
  if (!checkout) notFound();
  const t = await getTranslations("subscription.sandbox");
  const ts = await getTranslations("subscription");
  const locale = await getLocale();
  const plan = locale === "ar" ? checkout.planNameAr : checkout.planNameEn;

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-4 px-4 py-8">
      <Wordmark locale={locale} />
      <p role="note" className="flex items-start gap-2 rounded-lg border-2 border-dashed border-warning bg-warning-soft px-4 py-3 font-semibold text-warning-text">
        <FlaskConical className="mt-0.5 size-5 shrink-0" aria-hidden />
        {t("banner")}
      </p>
      <Card>
        <CardContent className="flex flex-col gap-4">
          <div>
            <h1 className="text-xl font-bold">{t("title")}</h1>
            <p className="mt-1 text-sm text-muted">{t("description")}</p>
          </div>
          <dl className="flex flex-col gap-2 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-muted">{t("plan")}</dt>
              <dd className="font-medium">
                {plan} · {ts(`interval.${checkout.billingInterval}`)}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted">{ts("checkout.subtotal")}</dt>
              <dd>
                <Money minor={checkout.amountMinor} currency={checkout.currency} locale={locale} />
              </dd>
            </div>
            {checkout.discountMinor > 0 ? (
              <div className="flex justify-between gap-3 text-success">
                <dt>{ts("checkout.discount", { code: checkout.couponCode ?? "" })}</dt>
                <dd>
                  <Money minor={-checkout.discountMinor} currency={checkout.currency} locale={locale} />
                </dd>
              </div>
            ) : null}
            <div className="flex justify-between gap-3 border-t border-border pt-2 text-base font-semibold">
              <dt>{ts("checkout.total")}</dt>
              <dd>
                <Money minor={checkout.totalMinor} currency={checkout.currency} locale={locale} />
              </dd>
            </div>
            <div className="flex justify-between gap-3 text-xs text-muted">
              <dt>{t("reference")}</dt>
              <dd className="num ltr truncate">{checkout.providerReference}</dd>
            </div>
          </dl>
          {checkout.status === "open" ? (
            <>
              <SandboxButtons reference={ref} />
              <Link href="/app/subscription?checkout=canceled" className="inline-flex min-h-11 items-center justify-center text-sm text-primary hover:underline">
                {t("cancel")}
              </Link>
            </>
          ) : (
            <div className="flex flex-col gap-2 text-sm">
              <p role="status">{t("closed", { status: t(`statuses.${checkout.status}`) })}</p>
              <Link href={`/app/subscription/return?checkout=${checkout.id}`} className="inline-flex min-h-11 items-center text-primary hover:underline">
                {t("seeResult")}
              </Link>
            </div>
          )}
        </CardContent>
      </Card>
      <p className="text-xs text-muted">{t("footnote")}</p>
    </main>
  );
}
