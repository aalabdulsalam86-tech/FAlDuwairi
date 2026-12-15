"use client";

import { useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ImageOff, MessageCircle, Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { money } from "@/lib/format";
import { multiplyMinor, sumMinor } from "@/lib/money";
import { whatsappLink } from "@/lib/whatsapp";

export interface StoreProduct {
  id: string;
  name: string;
  nameEn: string | null;
  description: string | null;
  priceMinor: number;
  imageUrl: string | null;
}

const MAX_QTY = 99;

/** Product list with quantities; "Order on WhatsApp" opens a chat with the chosen items. No checkout, no payment. */
export function StoreCart({
  businessName,
  whatsapp,
  currency,
  products,
}: {
  businessName: string;
  whatsapp: string;
  currency: string;
  products: StoreProduct[];
}) {
  const t = useTranslations("publicPages.store");
  const locale = useLocale();
  const [qty, setQty] = useState<Record<string, number>>({});
  const nameOf = (p: StoreProduct) => (locale === "en" && p.nameEn ? p.nameEn : p.name);
  const price = (minor: number) => money(minor, currency, locale);
  const change = (id: string, delta: number) =>
    setQty((prev) => {
      const next = Math.min(MAX_QTY, Math.max(0, (prev[id] ?? 0) + delta));
      const copy = { ...prev };
      if (next === 0) delete copy[id];
      else copy[id] = next;
      return copy;
    });

  const chosen = useMemo(() => products.filter((p) => (qty[p.id] ?? 0) > 0), [products, qty]);
  const count = chosen.reduce((n, p) => n + (qty[p.id] ?? 0), 0);
  const total = sumMinor(chosen.map((p) => multiplyMinor(p.priceMinor, qty[p.id] ?? 0)));
  const message = [
    t("messageGreeting", { business: businessName }),
    "",
    t("messageIntro"),
    ...chosen.map((p) => t("messageLine", { quantity: qty[p.id] ?? 0, name: nameOf(p), price: price(multiplyMinor(p.priceMinor, qty[p.id] ?? 0)) })),
    "",
    t("messageTotal", { total: price(total) }),
  ].join("\n");

  if (products.length === 0) return <p className="py-10 text-center text-muted">{t("empty")}</p>;

  return (
    <>
      <ul className="grid gap-3 sm:grid-cols-2">
        {products.map((p) => {
          const n = qty[p.id] ?? 0;
          const name = nameOf(p);
          return (
            <li key={p.id} className="flex gap-3 rounded-lg border border-border bg-surface p-3">
              <div className="size-20 shrink-0 overflow-hidden rounded-md bg-surface-2">
                {p.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- short-lived signed storage URL
                  <img src={p.imageUrl} alt="" className="size-full object-cover" loading="lazy" referrerPolicy="no-referrer" />
                ) : (
                  <span className="flex size-full items-center justify-center text-muted" aria-hidden>
                    <ImageOff className="size-5" />
                  </span>
                )}
              </div>
              <div className="flex min-w-0 flex-1 flex-col">
                <p className="font-medium">{name}</p>
                {p.description ? <p className="line-clamp-2 text-sm text-muted">{p.description}</p> : null}
                <div className="mt-auto flex items-center justify-between gap-2 pt-2">
                  <span className="num font-semibold">{price(p.priceMinor)}</span>
                  {n === 0 ? (
                    <Button type="button" variant="outline" size="sm" className="min-h-11" onClick={() => change(p.id, 1)} aria-label={`${t("add")} ${name}`}>
                      <Plus />
                      {t("add")}
                    </Button>
                  ) : (
                    <div className="flex items-center gap-1">
                      <Button type="button" variant="outline" size="icon" aria-label={t("decrease", { name })} onClick={() => change(p.id, -1)}>
                        <Minus />
                      </Button>
                      <span className="num w-8 text-center font-semibold" aria-live="polite" aria-label={t("quantity", { count: n })}>
                        {n}
                      </span>
                      <Button type="button" variant="outline" size="icon" aria-label={t("increase", { name })} onClick={() => change(p.id, 1)} disabled={n >= MAX_QTY}>
                        <Plus />
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      <div className="sticky bottom-0 z-10 -mx-4 mt-5 border-t border-border bg-surface/95 px-4 py-3 backdrop-blur safe-bottom">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 text-sm" aria-live="polite">
            <p className="font-medium">{t("selected", { count })}</p>
            {count > 0 ? <p className="num text-muted">{price(total)}</p> : <p className="text-muted">{t("chooseItems")}</p>}
          </div>
          {count > 0 ? (
            <Button asChild size="lg">
              <a href={whatsappLink(whatsapp, message)} target="_blank" rel="noopener noreferrer">
                <MessageCircle />
                {t("orderOnWhatsapp")}
              </a>
            </Button>
          ) : (
            <Button type="button" size="lg" disabled>
              <MessageCircle />
              {t("orderOnWhatsapp")}
            </Button>
          )}
        </div>
      </div>
    </>
  );
}
