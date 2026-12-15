"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Calculator, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, NativeSelect } from "@/components/ui/input";
import { Money } from "@/components/app/money";
import { MoneyInput } from "@/components/app/money-input";
import { unitEconomics } from "@/lib/finance";
import { formatPercent } from "@/lib/format";
import { currencyInfo, parseMoney, toDecimalString } from "@/lib/money";
import { cn } from "@/lib/utils";
import { ROUNDING_STEPS_MILLI, stepMinor, suggestPrice, totalUnitCost, type TargetMode } from "../../_lib/pricing";
import { applyPriceAction } from "../../actions";

interface Props {
  productId: string;
  currency: string;
  priceMinor: number;
  costMinor: number | null;
  packagingMinor: number | null;
  canWrite: boolean;
}

/**
 * Margin vs markup calculator. All maths is integer (minor units, basis points) through
 * src/lib/finance; nothing here uses floating-point money.
 */
export function PriceCalculator(props: Props) {
  const t = useTranslations("products.calculator");
  const te = useTranslations("errors");
  const locale = useLocale();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [cost, setCost] = useState(props.costMinor === null ? "" : toDecimalString(props.costMinor, props.currency));
  const [packaging, setPackaging] = useState(props.packagingMinor === null ? "" : toDecimalString(props.packagingMinor, props.currency));
  const [mode, setMode] = useState<TargetMode>("margin");
  const [percent, setPercent] = useState("40");
  const [step, setStep] = useState("");
  const info = currencyInfo(props.currency);

  const costMinor = parseMoney(cost, props.currency);
  const packagingMinor = parseMoney(packaging, props.currency);
  const costInvalid = cost.trim() !== "" && (costMinor === null || costMinor < 0);
  const packagingInvalid = packaging.trim() !== "" && (packagingMinor === null || packagingMinor < 0);
  const total = costInvalid || packagingInvalid ? null : totalUnitCost(costMinor, packagingMinor);
  const current = total === null ? null : unitEconomics(props.priceMinor, total);

  const result =
    costInvalid || packagingInvalid
      ? null
      : suggestPrice({
          unitCostMinor: costMinor,
          packagingMinor,
          mode,
          percent,
          roundingStepMinor: step ? stepMinor(Number(step), props.currency) : 0,
        });

  const apply = (priceMinor: number) =>
    start(async () => {
      try {
        const res = await applyPriceAction(props.productId, toDecimalString(priceMinor, props.currency));
        if (!res.ok) {
          toast.error(te(res.error));
          return;
        }
        toast.success(t("applied"));
        router.refresh();
      } catch {
        toast.error(te("network"));
      }
    });

  const stat = (label: string, value: React.ReactNode, tone?: string) => (
    <div className="rounded-md bg-surface-2 px-3 py-2">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className={cn("num mt-0.5 font-semibold", tone)}>{value}</dd>
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("unitCost")} htmlFor="calc-cost" error={costInvalid ? te("invalidAmount") : null} hint={t("unitCostHint")}>
          <MoneyInput
            id="calc-cost"
            currency={props.currency}
            locale={locale}
            value={cost}
            onChange={(e) => setCost(e.target.value)}
            aria-describedby="calc-cost-desc"
          />
        </Field>
        <Field label={t("packaging")} htmlFor="calc-packaging" error={packagingInvalid ? te("invalidAmount") : null}>
          <MoneyInput
            id="calc-packaging"
            currency={props.currency}
            locale={locale}
            value={packaging}
            onChange={(e) => setPackaging(e.target.value)}
          />
        </Field>
      </div>

      {total === null ? (
        <p className="rounded-md bg-warning-soft px-3 py-2 text-sm text-warning-text">{t("needCost")}</p>
      ) : (
        <section aria-labelledby="calc-current">
          <h3 id="calc-current" className="mb-2 text-sm font-semibold">
            {t("currentTitle", { price: toDecimalString(props.priceMinor, props.currency) })}
          </h3>
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {stat(t("totalCost"), <Money minor={total} currency={props.currency} locale={locale} />)}
            {stat(
              t("profitPerUnit"),
              <Money minor={current?.grossProfitMinor ?? null} currency={props.currency} locale={locale} tone="auto" />,
            )}
            {stat(t("margin"), formatPercent(current?.marginPercent ?? null, locale))}
            {stat(t("markup"), formatPercent(current?.markupPercent ?? null, locale))}
          </dl>
        </section>
      )}

      <div className="rounded-md border border-border px-3 py-2.5 text-sm">
        <p>
          <strong>{t("margin")}</strong> = {t("marginFormula")}
        </p>
        <p className="mt-1">
          <strong>{t("markup")}</strong> = {t("markupFormula")}
        </p>
        <p className="mt-1 text-xs text-muted">{t("example", { symbol: locale === "ar" ? info.symbolAr : info.symbolEn })}</p>
      </div>

      <section aria-labelledby="calc-target" className="flex flex-col gap-3">
        <h3 id="calc-target" className="flex items-center gap-2 text-sm font-semibold">
          <Calculator className="size-4" aria-hidden />
          {t("targetTitle")}
        </h3>
        <div className="grid grid-cols-2 gap-2" role="group" aria-label={t("targetType")}>
          {(["margin", "markup"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => setMode(m)}
              className={cn(
                "min-h-11 rounded-md border px-3 text-sm font-medium",
                mode === m
                  ? "border-primary bg-primary-soft text-primary-soft-foreground"
                  : "border-border-strong bg-surface hover:bg-surface-2",
              )}
            >
              {t(m === "margin" ? "byMargin" : "byMarkup")}
            </button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t(mode === "margin" ? "targetMargin" : "targetMarkup")} htmlFor="calc-percent">
            <div className="relative">
              <Input
                id="calc-percent"
                inputMode="decimal"
                dir="ltr"
                className="num pe-9"
                value={percent}
                onChange={(e) => setPercent(e.target.value)}
              />
              <span className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-sm text-muted" aria-hidden>
                %
              </span>
            </div>
          </Field>
          <Field label={t("rounding")} htmlFor="calc-step">
            <NativeSelect id="calc-step" value={step} onChange={(e) => setStep(e.target.value)}>
              <option value="">{t("noRounding")}</option>
              {ROUNDING_STEPS_MILLI.map((s) => (
                <option key={s} value={String(s)}>
                  {t("roundTo", { step: toDecimalString(stepMinor(s, props.currency), props.currency) })}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>

        {result && !result.ok ? (
          result.reason === "noCost" ? null : (
            <p className="text-sm text-danger-text" role="alert">
              {t(`problems.${result.reason}`)}
            </p>
          )
        ) : result?.ok ? (
          <div className="rounded-lg border border-primary/30 bg-primary-soft/40 p-3">
            <p className="text-sm text-muted">{t("suggested")}</p>
            <p className="mt-0.5 text-2xl font-bold">
              <Money minor={result.priceMinor} currency={props.currency} locale={locale} />
            </p>
            {result.priceMinor !== result.unroundedMinor ? (
              <p className="text-xs text-muted">
                {t("beforeRounding")} <Money minor={result.unroundedMinor} currency={props.currency} locale={locale} />
              </p>
            ) : null}
            <dl className="mt-3 grid grid-cols-3 gap-2">
              {stat(t("profitPerUnit"), <Money minor={result.profitMinor} currency={props.currency} locale={locale} tone="auto" />)}
              {stat(t("margin"), formatPercent(result.economics.marginPercent, locale))}
              {stat(t("markup"), formatPercent(result.economics.markupPercent, locale))}
            </dl>
            {props.canWrite ? (
              result.priceMinor === props.priceMinor ? (
                <p className="mt-3 flex items-center gap-1.5 text-sm text-success">
                  <Check className="size-4" aria-hidden />
                  {t("alreadyThisPrice")}
                </p>
              ) : (
                <Button className="mt-3 w-full sm:w-auto" onClick={() => apply(result.priceMinor)} loading={pending}>
                  {t("apply")}
                </Button>
              )
            ) : null}
          </div>
        ) : null}
      </section>
    </div>
  );
}
