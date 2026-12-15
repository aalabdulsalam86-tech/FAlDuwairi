"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { normalizeDigits } from "@/lib/money";
import { INVOICE_LANGUAGES, INVOICE_THEMES, invoiceSettingsSchema } from "@/lib/validation/settings";
import { updateInvoicesAction } from "../actions";
import { useFlowForm } from "./use-flow-form";

export interface InvoicesFormValues {
  invoicePrefix: string;
  invoiceLanguage: (typeof INVOICE_LANGUAGES)[number];
  invoiceTheme: (typeof INVOICE_THEMES)[number];
  invoiceDueDays: string;
  showInvoiceQr: boolean;
  invoiceTerms: string;
  invoiceFooter: string;
  paymentInstructions: string;
}

export function InvoicesForm({
  initial,
  themesAllowed,
  themesPlan,
  canManageBilling,
}: {
  initial: InvoicesFormValues;
  themesAllowed: boolean;
  themesPlan: string;
  canManageBilling: boolean;
}) {
  const t = useTranslations("settings.invoices");
  const tcommon = useTranslations("common");
  const router = useRouter();
  const f = useFlowForm("inv");
  const [values, setValues] = useState(initial);
  const dirty = JSON.stringify(values) !== JSON.stringify(initial);

  const set = <K extends keyof InvoicesFormValues>(key: K, value: InvoicesFormValues[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    f.clear(key);
  };

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = { ...values, invoiceDueDays: values.invoiceDueDays.trim() };
    if (!f.check(invoiceSettingsSchema, raw)) return;
    f.run(
      () => updateInvoicesAction(raw),
      () => {
        toast.success(t("saved"));
        router.refresh();
      },
    );
  };

  const text = (key: "invoiceTerms" | "invoiceFooter" | "paymentInstructions", label: string, max: number, hint?: string, placeholder?: string) => (
    <Field label={label} htmlFor={f.id(key)} error={f.err(key)} hint={hint} optional={tcommon("optional")} className="sm:col-span-2">
      <Textarea
        id={f.id(key)}
        rows={key === "invoiceFooter" ? 2 : 3}
        maxLength={max}
        value={values[key]}
        placeholder={placeholder}
        onChange={(e) => set(key, e.target.value)}
        aria-invalid={Boolean(f.errors[key])}
        aria-describedby={f.describedBy(key, Boolean(hint))}
      />
    </Field>
  );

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
          <Field label={t("prefix")} htmlFor={f.id("invoicePrefix")} error={f.err("invoicePrefix")} hint={t("prefixHint")}>
            <Input
              id={f.id("invoicePrefix")}
              dir="ltr"
              className="num"
              maxLength={6}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              value={values.invoicePrefix}
              onChange={(e) => set("invoicePrefix", e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6))}
              aria-invalid={Boolean(f.errors.invoicePrefix)}
              aria-describedby={f.describedBy("invoicePrefix", true)}
            />
          </Field>
          <Field label={t("language")} htmlFor={f.id("invoiceLanguage")}>
            <NativeSelect
              id={f.id("invoiceLanguage")}
              value={values.invoiceLanguage}
              onChange={(e) => set("invoiceLanguage", e.target.value as InvoicesFormValues["invoiceLanguage"])}
            >
              {INVOICE_LANGUAGES.map((l) => (
                <option key={l} value={l}>
                  {t(`languages.${l}`)}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <fieldset className="flex flex-col gap-2 sm:col-span-2">
            <legend className="mb-1.5 text-sm font-medium">{t("theme")}</legend>
            <div className="grid grid-cols-3 gap-2">
              {INVOICE_THEMES.map((th) => {
                const locked = th !== "classic" && !themesAllowed;
                return (
                  <label
                    key={th}
                    className="flex min-h-14 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-border p-2 text-center text-sm font-medium transition-colors hover:bg-surface-2 has-[:checked]:border-primary has-[:checked]:bg-primary-soft has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring"
                  >
                    <input
                      type="radio"
                      name="invoiceTheme"
                      className="sr-only"
                      value={th}
                      checked={values.invoiceTheme === th}
                      disabled={locked}
                      onChange={() => set("invoiceTheme", th)}
                    />
                    <span>{t(`themes.${th}`)}</span>
                    {locked ? (
                      <span className="inline-flex items-center gap-1 text-xs font-normal text-muted">
                        <Lock className="size-3" aria-hidden />
                        {t("themeLocked", { plan: themesPlan })}
                      </span>
                    ) : null}
                  </label>
                );
              })}
            </div>
            {!themesAllowed && canManageBilling ? (
              <Link href="/app/subscription?feature=invoice_themes" className="inline-flex min-h-11 items-center self-start text-sm font-medium text-primary underline-offset-4 hover:underline">
                {tcommon("upgrade")}
              </Link>
            ) : null}
          </fieldset>
          <Field label={t("dueDays")} htmlFor={f.id("invoiceDueDays")} error={f.err("invoiceDueDays")} hint={t("dueDaysHint")}>
            <Input
              id={f.id("invoiceDueDays")}
              inputMode="numeric"
              dir="ltr"
              className="num"
              maxLength={3}
              autoComplete="off"
              value={values.invoiceDueDays}
              onChange={(e) => set("invoiceDueDays", normalizeDigits(e.target.value).replace(/\D/g, ""))}
              aria-invalid={Boolean(f.errors.invoiceDueDays)}
              aria-describedby={f.describedBy("invoiceDueDays", true)}
            />
          </Field>
          <div className="flex items-start gap-3 sm:pt-7">
            <Switch
              id={f.id("showInvoiceQr")}
              checked={values.showInvoiceQr}
              onCheckedChange={(v) => set("showInvoiceQr", v)}
              aria-describedby={`${f.id("showInvoiceQr")}-hint`}
              className="mt-0.5"
            />
            <div>
              <label htmlFor={f.id("showInvoiceQr")} className="text-sm font-medium">
                {t("showQr")}
              </label>
              <p id={`${f.id("showInvoiceQr")}-hint`} className="text-xs text-muted">
                {t("showQrHint")}
              </p>
            </div>
          </div>
          {text("paymentInstructions", t("paymentInstructions"), 1000, t("paymentInstructionsHint"))}
          {text("invoiceTerms", t("terms"), 2000)}
          {text("invoiceFooter", t("footer"), 500, undefined, t("footerPlaceholder"))}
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
