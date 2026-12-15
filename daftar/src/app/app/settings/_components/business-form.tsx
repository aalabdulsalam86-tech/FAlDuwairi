"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { CATEGORIES, SALES_CHANNELS, type SalesChannel } from "@/lib/validation/onboarding";
import { businessProfileSchema } from "@/lib/validation/settings";
import { cn } from "@/lib/utils";
import { updateBusinessProfileAction } from "../actions";
import { useFlowForm } from "./use-flow-form";

export interface BusinessFormValues {
  name: string;
  slug: string;
  category: string;
  channels: string[];
  phone: string;
  instagram: string;
  address: string;
  orderPrefix: string;
}

export function BusinessForm({
  initial,
  country,
  countryLabel,
  currency,
  timezone,
  year,
}: {
  initial: BusinessFormValues;
  country: string;
  countryLabel: string;
  currency: string;
  timezone: string;
  year: number;
}) {
  const t = useTranslations("settings.business");
  const tc = useTranslations("statuses.category");
  const tch = useTranslations("statuses.channel");
  const tcommon = useTranslations("common");
  const router = useRouter();
  const f = useFlowForm("biz");
  const [values, setValues] = useState(initial);
  const dirty = JSON.stringify(values) !== JSON.stringify(initial);

  const set = <K extends keyof BusinessFormValues>(key: K, value: BusinessFormValues[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    f.clear(key);
  };

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!f.check(businessProfileSchema(country), values)) return;
    f.run(
      () => updateBusinessProfileAction(values),
      () => {
        toast.success(t("saved"));
        router.refresh();
      },
    );
  };

  const toggleChannel = (c: SalesChannel) =>
    set("channels", values.channels.includes(c) ? values.channels.filter((x) => x !== c) : [...values.channels, c]);

  return (
    <Card>
      <form onSubmit={onSubmit} noValidate>
        <CardHeader>
          <div>
            <CardTitle>{t("title")}</CardTitle>
            <CardDescription className="mt-1">{t("description")}</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field label={t("name")} htmlFor={f.id("name")} error={f.err("name")} className="sm:col-span-2">
            <Input
              id={f.id("name")}
              value={values.name}
              onChange={(e) => set("name", e.target.value)}
              maxLength={120}
              autoComplete="organization"
              required
              aria-invalid={Boolean(f.errors.name)}
              aria-describedby={f.describedBy("name")}
            />
          </Field>
          <Field label={t("slug")} htmlFor={f.id("slug")} error={f.err("slug")} hint={t("slugHint")}>
            <Input
              id={f.id("slug")}
              value={values.slug}
              onChange={(e) => set("slug", e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 40))}
              dir="ltr"
              className="num"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoComplete="off"
              maxLength={40}
              aria-invalid={Boolean(f.errors.slug)}
              aria-describedby={f.describedBy("slug", true)}
            />
          </Field>
          <Field label={t("category")} htmlFor={f.id("category")} error={f.err("category")}>
            <NativeSelect id={f.id("category")} value={values.category} onChange={(e) => set("category", e.target.value)} aria-describedby={f.describedBy("category")}>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {tc(c)}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <fieldset className="flex flex-col gap-2 sm:col-span-2">
            <legend className="mb-1.5 text-sm font-medium">{t("channels")}</legend>
            <div className="flex flex-wrap gap-2">
              {SALES_CHANNELS.map((c) => {
                const on = values.channels.includes(c);
                return (
                  <label
                    key={c}
                    className={cn(
                      "inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border px-4 text-sm transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring",
                      on ? "border-primary bg-primary-soft text-primary-soft-foreground" : "border-border hover:bg-surface-2",
                    )}
                  >
                    <input type="checkbox" className="sr-only" checked={on} onChange={() => toggleChannel(c)} />
                    {tch(c)}
                  </label>
                );
              })}
            </div>
          </fieldset>
          <Field label={t("phone")} htmlFor={f.id("phone")} error={f.err("phone")} hint={t("phoneHint")} optional={tcommon("optional")}>
            <Input
              id={f.id("phone")}
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              dir="ltr"
              className="num"
              maxLength={40}
              value={values.phone}
              onChange={(e) => set("phone", e.target.value)}
              aria-invalid={Boolean(f.errors.phone)}
              aria-describedby={f.describedBy("phone", true)}
            />
          </Field>
          <Field label={t("instagram")} htmlFor={f.id("instagram")} error={f.err("instagram")} optional={tcommon("optional")}>
            <div className="relative" dir="ltr">
              <span className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden>
                @
              </span>
              <Input
                id={f.id("instagram")}
                dir="ltr"
                className="ps-8"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                autoComplete="off"
                maxLength={200}
                value={values.instagram}
                onChange={(e) => set("instagram", e.target.value)}
                aria-invalid={Boolean(f.errors.instagram)}
                aria-describedby={f.describedBy("instagram")}
              />
            </div>
          </Field>
          <Field label={t("address")} htmlFor={f.id("address")} error={f.err("address")} hint={t("addressHint")} optional={tcommon("optional")} className="sm:col-span-2">
            <Textarea
              id={f.id("address")}
              rows={2}
              maxLength={300}
              autoComplete="street-address"
              value={values.address}
              onChange={(e) => set("address", e.target.value)}
              aria-invalid={Boolean(f.errors.address)}
              aria-describedby={f.describedBy("address", true)}
            />
          </Field>
          <Field
            label={t("orderPrefix")}
            htmlFor={f.id("orderPrefix")}
            error={f.err("orderPrefix")}
            hint={t("orderPrefixHint", { example: `${values.orderPrefix || "DF"}-${year}-0001` })}
          >
            <Input
              id={f.id("orderPrefix")}
              dir="ltr"
              className="num"
              maxLength={6}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              value={values.orderPrefix}
              onChange={(e) => set("orderPrefix", e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6))}
              aria-invalid={Boolean(f.errors.orderPrefix)}
              aria-describedby={f.describedBy("orderPrefix", true)}
            />
          </Field>
          <div className="rounded-md border border-border bg-surface-2 p-3 text-sm sm:col-span-2">
            <p className="font-medium">{t("region")}</p>
            <dl className="mt-2 grid grid-cols-3 gap-2">
              <div>
                <dt className="text-xs text-muted">{t("country")}</dt>
                <dd>{countryLabel}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">{t("currency")}</dt>
                <dd className="num">{currency}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">{t("timezone")}</dt>
                <dd className="num break-all" dir="ltr">
                  {timezone}
                </dd>
              </div>
            </dl>
            <p className="mt-2 text-xs text-muted">{t("regionNote")}</p>
          </div>
        </CardContent>
        <CardFooter className="justify-end">
          <Button type="submit" loading={f.pending} disabled={!dirty}>
            {tcommon("save")}
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}
