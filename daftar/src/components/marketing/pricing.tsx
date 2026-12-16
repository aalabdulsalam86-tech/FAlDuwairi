import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Building2, Check, ClipboardList, Minus, Package, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatMoney } from "@/lib/money";
import { TRIAL_DAYS, TRIAL_PLAN, type PlanLimits } from "@/lib/entitlements";
import { Button } from "@/components/ui/button";
import { CheckList } from "./section";
import { addedFeatures, comparisonFeatures, planName, type PublicPlan } from "./plan-catalog";

// The monthly/yearly switch is two native radio buttons; CSS :has() swaps the prices, so it needs no JavaScript.
const YEARLY_ON = "group-has-[.billing-yearly:checked]/pricing:block";
const MONTHLY_ON = "group-has-[.billing-yearly:checked]/pricing:hidden";
const toggleLabel =
  "flex h-11 cursor-pointer select-none items-center gap-2 rounded-full px-4 text-sm font-medium text-muted transition-colors has-[:checked]:bg-primary has-[:checked]:text-primary-foreground has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring";

/** Plan cards with the monthly/yearly switch. Prices, limits and features come from the plan data. */
export async function PricingPlans({ plans }: { plans: readonly PublicPlan[] }) {
  const t = await getTranslations("landing.pricing");
  const locale = await getLocale();
  const limitLabels = (limits: PlanLimits) => [
    { key: "orders", icon: ClipboardList, text: limits.ordersPerMonth === null ? t("limits.ordersUnlimited") : t("limits.orders", { count: String(limits.ordersPerMonth) }) },
    { key: "products", icon: Package, text: limits.products === null ? t("limits.productsUnlimited") : t("limits.products", { count: String(limits.products) }) },
    {
      key: "users",
      icon: Users,
      text: limits.users === null ? t("compare.unlimited") : limits.users === 1 ? t("limits.usersOne") : t("limits.users", { count: String(limits.users) }),
    },
    {
      key: "businesses",
      icon: Building2,
      text:
        limits.businesses === null
          ? t("compare.unlimited")
          : limits.businesses === 1
            ? t("limits.businessesOne")
            : t("limits.businesses", { count: String(limits.businesses) }),
    },
  ];
  return (
    <div className="group/pricing">
      <fieldset className="mx-auto flex w-fit items-center gap-1 rounded-full border border-border bg-surface p-1 shadow-sm">
        <legend className="sr-only">{t("billing.legend")}</legend>
        <label className={toggleLabel}>
          <input type="radio" name="billing" value="month" defaultChecked className="sr-only" />
          {t("billing.monthly")}
        </label>
        <label className={toggleLabel}>
          <input type="radio" name="billing" value="year" className="billing-yearly sr-only" />
          {t("billing.yearly")}
          <span className="rounded-full bg-secondary-soft px-2 py-0.5 text-xs font-semibold text-secondary-foreground">{t("billing.yearlyBadge")}</span>
        </label>
      </fieldset>

      <ul className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {plans.map((plan, index) => {
          const isTrial = plan.id === TRIAL_PLAN;
          const isFree = plan.priceMonthlyMinor === 0;
          const previous = index > 0 ? plans[index - 1] : undefined;
          const added = addedFeatures(plans, index);
          const price = (minor: number) => formatMoney(minor, plan.currency, { locale: locale === "en" ? "en" : "ar" });
          return (
            <li
              key={plan.id}
              className={cn(
                "relative flex flex-col rounded-2xl border border-border bg-surface p-6 shadow-[var(--shadow-card)]",
                isTrial && "border-primary shadow-[var(--shadow-raised)] ring-1 ring-primary",
              )}
            >
              {isTrial ? (
                <p className="absolute -top-3 start-6 rounded-full bg-secondary px-3 py-1 text-xs font-bold text-[#3b2a08]">
                  {t("trialBadge", { days: String(TRIAL_DAYS) })}
                </p>
              ) : null}
              <h3 className="text-lg font-bold">{planName(plan, locale)}</h3>
              <p className="mt-1 min-h-10 text-sm text-muted">{t(`plans.${plan.id}`)}</p>
              <div className="mt-5 min-h-[4.75rem]">
                {isFree ? (
                  <>
                    <p className="text-3xl font-bold">{t("free")}</p>
                    <p className="mt-1 text-sm text-muted">{t("noSubscription")}</p>
                  </>
                ) : (
                  <>
                    <p className={MONTHLY_ON}>
                      <span className="num text-3xl font-bold">{price(plan.priceMonthlyMinor)}</span>{" "}
                      <span className="text-sm text-muted">{t("perMonth")}</span>
                    </p>
                    <div className={cn("hidden", YEARLY_ON)}>
                      <p>
                        <span className="num text-3xl font-bold">{price(plan.priceYearlyMinor)}</span>{" "}
                        <span className="text-sm text-muted">{t("perYear")}</span>
                      </p>
                      <p className="mt-1 text-sm font-medium text-success">{t("yearlyNote")}</p>
                    </div>
                  </>
                )}
              </div>
              <Button asChild variant={isTrial ? "primary" : "outline"} className="mt-4 w-full">
                <Link href="/register">{isFree ? t("cta.free") : isTrial ? t("cta.trial") : t("cta.paid")}</Link>
              </Button>
              <ul className="mt-6 space-y-2 text-sm">
                {limitLabels(plan.limits).map(({ key, icon: Icon, text }) => (
                  <li key={key} className="flex items-center gap-2">
                    <Icon aria-hidden className="size-4 shrink-0 text-muted" />
                    <span>{text}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-5 border-t border-border pt-5">
                <p className="text-sm font-semibold">
                  {previous ? t("everythingIn", { plan: planName(previous, locale) }) : t("includes")}
                </p>
                <CheckList items={added.map((f) => t(`features.${f}`))} className="mt-3" />
              </div>
            </li>
          );
        })}
      </ul>
      <p className="mt-6 text-center text-sm text-muted">
        {t("currencyNote")} {t("fairUse")}
      </p>
    </div>
  );
}

/** Feature-by-plan comparison table (scrolls sideways on small screens with the feature column pinned). */
export async function PlanComparison({ plans }: { plans: readonly PublicPlan[] }) {
  const t = await getTranslations("landing.pricing");
  const locale = await getLocale();
  const limitValue = (v: number | null) => (v === null ? t("compare.unlimited") : <span className="num">{v}</span>);
  const limitRows: { label: string; key: keyof PlanLimits }[] = [
    { label: t("compare.orders"), key: "ordersPerMonth" },
    { label: t("compare.products"), key: "products" },
    { label: t("compare.users"), key: "users" },
    { label: t("compare.businesses"), key: "businesses" },
  ];
  const cell = "px-3 py-3 text-center";
  const rowHead = "sticky start-0 z-10 bg-surface px-4 py-3 text-start font-normal";
  return (
    <div className="relative overflow-x-auto rounded-xl border border-border bg-surface" tabIndex={0} role="region" aria-labelledby="compare-title">
      <table className="w-full min-w-[640px] border-collapse text-sm">
        <caption className="sr-only">{t("compare.caption")}</caption>
        <thead>
          <tr className="border-b border-border">
            <th scope="col" className={cn(rowHead, "font-semibold text-muted")}>
              {t("compare.feature")}
            </th>
            {plans.map((p) => (
              <th key={p.id} scope="col" className={cn(cell, "text-base font-bold", p.id === TRIAL_PLAN && "text-primary")}>
                {planName(p, locale)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <th colSpan={plans.length + 1} scope="colgroup" className="bg-surface-2 px-4 py-2 text-start text-xs font-semibold text-muted">
              {t("compare.limits")}
            </th>
          </tr>
          {limitRows.map((row) => (
            <tr key={row.key} className="border-b border-border">
              <th scope="row" className={rowHead}>
                {row.label}
              </th>
              {plans.map((p) => (
                <td key={p.id} className={cell}>
                  {limitValue(p.limits[row.key])}
                </td>
              ))}
            </tr>
          ))}
          <tr>
            <th colSpan={plans.length + 1} scope="colgroup" className="bg-surface-2 px-4 py-2 text-start text-xs font-semibold text-muted">
              {t("compare.featuresGroup")}
            </th>
          </tr>
          {comparisonFeatures(plans).map((f) => (
            <tr key={f} className="border-b border-border last:border-b-0">
              <th scope="row" className={rowHead}>
                {t(`features.${f}`)}
              </th>
              {plans.map((p) => {
                const has = p.features.includes(f);
                return (
                  <td key={p.id} className={cell}>
                    {has ? (
                      <Check aria-hidden className="mx-auto size-5 text-success" />
                    ) : (
                      <Minus aria-hidden className="mx-auto size-4 text-muted/60" />
                    )}
                    <span className="sr-only">{has ? t("compare.included") : t("compare.notIncluded")}</span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Trial explanation box (the Business plan, no card). */
export async function TrialNote() {
  const t = await getTranslations("landing.pricing");
  const days = String(TRIAL_DAYS);
  return (
    <div className="rounded-xl border border-primary/20 bg-primary-soft p-6 text-primary-soft-foreground">
      <h2 className="text-lg font-bold">{t("trial.title", { days })}</h2>
      <p className="mt-2 text-pretty">{t("trial.body", { days })}</p>
    </div>
  );
}
