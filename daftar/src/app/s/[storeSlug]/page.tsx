import type { Metadata } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getPublicStorefront } from "@/server/services/storefront";
import { PublicShell, TooManyRequests, publicRateOk } from "@/app/invoice/[token]/_components/public-shell";
import { StoreCart } from "./_components/store-cart";

export const dynamic = "force-dynamic";

const load = cache(async (slug: string) => {
  if (!(await publicRateOk("store"))) return { state: "limited" as const };
  const data = await getPublicStorefront(slug);
  return data ? { state: "ok" as const, data } : { state: "missing" as const };
});

export async function generateMetadata({ params }: { params: Promise<{ storeSlug: string }> }): Promise<Metadata> {
  const { storeSlug } = await params;
  const r = await load(storeSlug);
  if (r.state !== "ok") return { robots: { index: false, follow: false } };
  return {
    title: r.data.business.name,
    description: r.data.intro?.slice(0, 160) ?? undefined,
    // Only a live, real store is indexable; demo businesses never are.
    robots: r.data.business.isDemo ? { index: false, follow: false } : { index: true, follow: false },
  };
}

export default async function StorePage({ params }: { params: Promise<{ storeSlug: string }> }) {
  const { storeSlug } = await params;
  const r = await load(storeSlug);
  if (r.state === "limited") return <TooManyRequests />;
  if (r.state === "missing") notFound();
  const s = r.data;
  const t = await getTranslations("publicPages.store");
  return (
    <PublicShell business={{ name: s.business.name, phone: null, instagram: s.business.instagram }} wide isPrivate={false}>
      <h1 className="text-2xl font-bold">{s.business.name}</h1>
      {s.intro ? <p className="mt-2 whitespace-pre-line text-muted">{s.intro}</p> : null}
      <p className="mt-3 mb-5 rounded-md bg-surface px-3 py-2 text-xs text-muted">{t("pricesNote")}</p>
      <StoreCart businessName={s.business.name} whatsapp={s.whatsapp} currency={s.business.currency} products={s.products} />
    </PublicShell>
  );
}
