"use client";

import { useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { AlertTriangle, Plus, RotateCcw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Field, NativeSelect, Textarea } from "@/components/ui/input";
import { DEFAULT_TEMPLATES, PLACEHOLDERS, renderTemplate, TEMPLATE_KEYS, unknownPlaceholders, type TemplateKey, type TemplateValues } from "@/lib/whatsapp";
import { toDecimalString } from "@/lib/money";
import { cn } from "@/lib/utils";
import { saveTemplateAction } from "../actions";
import { useFlowForm } from "./use-flow-form";

type Lang = "ar" | "en";
type TemplateSet = Record<TemplateKey, Record<Lang, string>>;

export function TemplatesEditor({
  templates,
  businessName,
  orderPrefix,
  currency,
  year,
  appUrl,
}: {
  templates: TemplateSet;
  businessName: string;
  orderPrefix: string;
  currency: string;
  year: number;
  appUrl: string;
}) {
  const t = useTranslations("settings.templates");
  const tcommon = useTranslations("common");
  const ts = useTranslations("settings");
  const locale = useLocale();
  const f = useFlowForm("tpl");
  const [saved, setSaved] = useState(templates);
  const [drafts, setDrafts] = useState<Partial<Record<string, string>>>({});
  const [key, setKey] = useState<TemplateKey>(TEMPLATE_KEYS[0]);
  const [lang, setLang] = useState<Lang>(locale === "en" ? "en" : "ar");
  const [confirmReset, setConfirmReset] = useState(false);

  const draftKey = `${key}:${lang}`;
  const body = drafts[draftKey] ?? saved[key][lang];
  const dirty = body !== saved[key][lang];
  const isDefault = saved[key][lang] === DEFAULT_TEMPLATES[key][lang];
  const unknown = unknownPlaceholders(body);

  const sample = useMemo<TemplateValues>(
    () => ({
      customer_name: t("sample.customerName"),
      order_number: `${orderPrefix}-${year}-0042`,
      order_total: toDecimalString(12500, currency),
      paid_amount: toDecimalString(5000, currency),
      remaining_amount: toDecimalString(7500, currency),
      delivery_date: t("sample.deliveryDate"),
      delivery_time: t("sample.deliveryTime"),
      business_name: businessName,
      payment_link: `${appUrl}/pay/…`,
      invoice_link: `${appUrl}/invoice/…`,
      tracking_link: `${appUrl}/order/…`,
    }),
    [t, orderPrefix, year, currency, businessName, appUrl],
  );
  const preview = renderTemplate(body, sample);

  const setBody = (value: string) => {
    setDrafts((d) => ({ ...d, [draftKey]: value }));
    f.clear("body");
  };

  const insert = (placeholder: string) => {
    const el = document.getElementById(f.id("body")) as HTMLTextAreaElement | null;
    const token = `{{${placeholder}}}`;
    const start = el?.selectionStart ?? body.length;
    const end = el?.selectionEnd ?? body.length;
    const next = body.slice(0, start) + token + body.slice(end);
    setBody(next);
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const save = (text: string, message: string) =>
    f.run(
      () => saveTemplateAction({ key, language: lang, body: text }),
      () => {
        setSaved((s) => ({ ...s, [key]: { ...s[key], [lang]: text.trim() } }));
        setDrafts((d) => {
          const { [draftKey]: _removed, ...rest } = d;
          return rest;
        });
        setConfirmReset(false);
        toast.success(message);
      },
    );

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!body.trim()) return f.setErrors({ body: "requiredField" });
    save(body, t("saved"));
  };

  return (
    <Card>
      <form onSubmit={onSubmit} noValidate>
        <CardHeader>
          <div>
            <CardTitle>{t("title")}</CardTitle>
            <CardDescription className="mt-1">{t("description")}</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
            <Field label={t("template")} htmlFor={f.id("key")}>
              <NativeSelect id={f.id("key")} value={key} onChange={(e) => setKey(e.target.value as TemplateKey)}>
                {TEMPLATE_KEYS.map((k) => (
                  <option key={k} value={k}>
                    {t(`keys.${k}`)}
                    {drafts[`${k}:ar`] !== undefined || drafts[`${k}:en`] !== undefined ? " •" : ""}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <div className="flex flex-col gap-1.5">
              <span id={`${f.id("lang")}-label`} className="text-sm font-medium">
                {t("language")}
              </span>
              <div role="radiogroup" aria-labelledby={`${f.id("lang")}-label`} className="inline-flex rounded-lg bg-surface-2 p-1">
                {(["ar", "en"] as const).map((l) => (
                  <button
                    key={l}
                    type="button"
                    role="radio"
                    aria-checked={lang === l}
                    onClick={() => setLang(l)}
                    className={cn("min-h-9 rounded-md px-4 text-sm font-medium text-muted", lang === l && "bg-surface text-foreground shadow-sm")}
                  >
                    {t(`languages.${l}`)}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={isDefault ? "neutral" : "primary"}>{isDefault ? t("default") : t("customised")}</Badge>
            {dirty ? <Badge tone="warning">{ts("unsaved")}</Badge> : null}
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="flex flex-col gap-3">
              <Field label={t("body")} htmlFor={f.id("body")} error={f.err("body")}>
                <Textarea
                  id={f.id("body")}
                  dir={lang === "ar" ? "rtl" : "ltr"}
                  lang={lang}
                  rows={10}
                  maxLength={2000}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  className="font-normal"
                  aria-invalid={Boolean(f.errors.body) || unknown.length > 0}
                  aria-describedby={[f.errors.body ? `${f.id("body")}-desc` : null, unknown.length ? `${f.id("body")}-unknown` : null].filter(Boolean).join(" ") || undefined}
                />
              </Field>
              {unknown.length > 0 ? (
                <p id={`${f.id("body")}-unknown`} role="status" className="flex items-start gap-2 rounded-md bg-warning-soft px-3 py-2 text-sm text-warning-text">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                  <span>
                    {t.rich("unknown", {
                      list: unknown.map((u) => `{{${u}}}`).join(", "),
                      code: (chunks) => (
                        <span dir="ltr" className="font-mono text-xs">
                          {chunks}
                        </span>
                      ),
                    })}
                  </span>
                </p>
              ) : null}
              <div className="flex flex-col gap-2">
                <p className="text-xs font-medium text-muted">{t("insert")}</p>
                <div className="flex flex-wrap gap-1.5">
                  {PLACEHOLDERS.map((p) => (
                    <Button
                      key={p}
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => insert(p)}
                      aria-label={t("insertField", { field: t(`fields.${p}`) })}
                    >
                      <Plus aria-hidden />
                      {t(`fields.${p}`)}
                    </Button>
                  ))}
                </div>
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <p className="text-sm font-medium">
                {t("preview")} <span className="text-xs font-normal text-muted">({t("previewHint")})</span>
              </p>
              <div className="rounded-lg bg-[#e5ddd5] p-3 dark:bg-surface-2">
                <div
                  dir={lang === "ar" ? "rtl" : "ltr"}
                  lang={lang}
                  aria-live="polite"
                  className="max-w-[90%] whitespace-pre-wrap break-words rounded-lg rounded-ss-none bg-[#dcf8c6] px-3 py-2 text-[15px] leading-relaxed text-[#111b21] shadow-sm"
                >
                  {preview}
                </div>
              </div>
            </div>
          </div>
        </CardContent>
        <CardFooter className="flex-wrap justify-between">
          <Button type="button" variant="ghost" onClick={() => setConfirmReset(true)} disabled={isDefault && !dirty}>
            <RotateCcw aria-hidden />
            {t("reset")}
          </Button>
          <Button type="submit" loading={f.pending && !confirmReset} disabled={!dirty}>
            {tcommon("save")}
          </Button>
        </CardFooter>
      </form>
      <ConfirmDialog
        open={confirmReset}
        onOpenChange={setConfirmReset}
        title={t("resetTitle")}
        description={t("resetBody")}
        confirmLabel={t("reset")}
        cancelLabel={tcommon("cancel")}
        loading={f.pending}
        onConfirm={() => save(DEFAULT_TEMPLATES[key][lang], t("resetDone"))}
      />
    </Card>
  );
}
