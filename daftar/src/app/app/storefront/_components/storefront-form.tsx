"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Copy, ExternalLink, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox, Field, Input, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Money } from "@/components/app/money";
import { formatPhone } from "@/lib/phone";
import { saveStorefrontAction } from "../actions";

export function StorefrontForm({
  url,
  currency,
  initial,
  products,
}: {
  url: string;
  currency: string;
  initial: { isEnabled: boolean; intro: string | null; whatsapp: string | null; productIds: string[] };
  products: { id: string; name: string; priceMinor: number }[];
}) {
  const t = useTranslations("publicPages.storefrontAdmin");
  const te = useTranslations("errors");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [enabled, setEnabled] = useState(initial.isEnabled);
  const [intro, setIntro] = useState(initial.intro ?? "");
  const [whatsapp, setWhatsapp] = useState(initial.whatsapp ? formatPhone(initial.whatsapp) : "");
  const available = new Set(products.map((p) => p.id));
  const [selected, setSelected] = useState<string[]>(initial.productIds.filter((id) => available.has(id)));
  const [errors, setErrors] = useState<Record<string, string>>({});

  const toggle = (id: string, on: boolean) =>
    setSelected((prev) => (on ? (prev.includes(id) ? prev : [...prev, id]) : prev.filter((x) => x !== id)));

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (enabled && !whatsapp.trim()) {
      setErrors({ whatsapp: "requiredField" });
      toast.error(t("whatsappRequired"));
      return;
    }
    start(async () => {
      try {
        const res = await saveStorefrontAction({ isEnabled: enabled, intro, whatsapp, productIds: selected });
        if (!res.ok) {
          setErrors(res.fieldErrors ?? {});
          return void toast.error(te(res.error));
        }
        setErrors({});
        toast.success(t("saved"));
        router.refresh();
      } catch {
        toast.error(te("network"));
      }
    });
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success(tc("copied"));
    } catch {
      toast.error(te("unknown"));
    }
  };

  return (
    <form onSubmit={save} noValidate className="flex flex-col gap-4">
      <Card>
        <CardContent className="flex flex-col gap-4 pt-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <label htmlFor="store-enabled" className="font-medium">
                {t("enabled")}
              </label>
              <p className="mt-1 text-sm text-muted">{t("enabledHint")}</p>
            </div>
            <Switch id="store-enabled" checked={enabled} onCheckedChange={setEnabled} />
          </div>
          <div className="flex flex-col gap-2">
            <Field label={t("link")} htmlFor="store-url">
              <Input id="store-url" readOnly value={url} dir="ltr" className="num text-sm" onFocus={(e) => e.currentTarget.select()} />
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" className="min-h-11" onClick={() => void copy()}>
                <Copy />
                {t("copy")}
              </Button>
              {initial.isEnabled ? (
                <Button variant="ghost" size="sm" className="min-h-11" asChild>
                  <a href={url} target="_blank" rel="noopener noreferrer">
                    <ExternalLink />
                    {t("open")}
                  </a>
                </Button>
              ) : null}
            </div>
          </div>
          <p className="rounded-md bg-surface-2 px-3 py-2 text-sm text-muted">{t("noCheckout")}</p>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="grid gap-4 pt-5">
          <Field label={t("whatsapp")} htmlFor="store-whatsapp" hint={t("whatsappHint")} error={errors.whatsapp ? te(errors.whatsapp as never) : null}>
            <Input
              id="store-whatsapp"
              type="tel"
              inputMode="tel"
              dir="ltr"
              className="num"
              value={whatsapp}
              onChange={(e) => {
                setWhatsapp(e.target.value);
                setErrors((prev) => {
                  const next = { ...prev };
                  delete next.whatsapp;
                  return next;
                });
              }}
              aria-describedby="store-whatsapp-desc"
              aria-invalid={errors.whatsapp ? true : undefined}
            />
          </Field>
          <Field label={t("intro")} htmlFor="store-intro" optional={tc("optional")} hint={t("introHint")} error={errors.intro ? te(errors.intro as never) : null}>
            <Textarea id="store-intro" rows={3} maxLength={1000} dir="auto" value={intro} onChange={(e) => setIntro(e.target.value)} aria-describedby="store-intro-desc" />
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("products")}</CardTitle>
          <CardDescription>{t("productsHint")}</CardDescription>
        </CardHeader>
        <CardContent>
          {products.length === 0 ? (
            <div className="flex flex-col items-start gap-3">
              <p className="text-sm text-muted">{t("noProducts")}</p>
              <Button variant="outline" asChild>
                <Link href="/app/products">
                  <Plus />
                  {t("addProducts")}
                </Link>
              </Button>
            </div>
          ) : (
            <>
              <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
                <span className="num text-muted">{t("selectedCount", { count: selected.length })}</span>
                <Button type="button" variant="ghost" size="sm" className="min-h-11" onClick={() => setSelected(products.slice(0, 200).map((p) => p.id))}>
                  {t("selectAll")}
                </Button>
                <Button type="button" variant="ghost" size="sm" className="min-h-11" onClick={() => setSelected([])}>
                  {t("clearAll")}
                </Button>
              </div>
              <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
                {products.map((p) => {
                  const id = `store-p-${p.id}`;
                  return (
                    <li key={p.id}>
                      <label htmlFor={id} className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 hover:bg-surface-2/60">
                        <Checkbox id={id} checked={selected.includes(p.id)} onChange={(e) => toggle(p.id, e.target.checked)} />
                        <span className="min-w-0 flex-1 truncate">{p.name}</span>
                        <Money minor={p.priceMinor} currency={currency} locale={locale} className="text-sm text-muted" />
                      </label>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </CardContent>
      </Card>

      <div className="flex justify-end">
        <Button type="submit" loading={pending} className="w-full sm:w-auto">
          {t("save")}
        </Button>
      </div>
    </form>
  );
}
