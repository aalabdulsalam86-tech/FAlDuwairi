"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  ArrowRight,
  CakeSlice,
  Check,
  Flower2,
  Globe,
  ImagePlus,
  MessageCircle,
  Palette,
  Plus,
  Scissors,
  Shirt,
  ShoppingBag,
  Smartphone,
  SprayCan,
  Store,
  UtensilsCrossed,
  Wrench,
  X,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Field, Input, NativeSelect } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { MoneyInput } from "@/components/app/money-input";
import { GOVERNORATES, type Governorate } from "@/lib/kuwait/areas";
import {
  blankOnboarding,
  CATEGORIES,
  COUNTRIES,
  countryDefaults,
  CURRENCY_CODES,
  isValidSlug,
  MAX_SLOTS,
  ONBOARDING_STEPS,
  onboardingSchema,
  SALES_CHANNELS,
  slugify,
  STEP_FIELDS,
  stepOfField,
  suggestOrderPrefix,
  SUGGESTED_SLOTS,
  TIMEZONES,
  type Category,
  type CountryCode,
  type OnboardingValues,
  type SalesChannel,
} from "@/lib/validation/onboarding";
import { LOGO_MAX_BYTES, LOGO_TYPES } from "@/lib/validation/settings";
import { cn } from "@/lib/utils";
import { focusFirstError, issuesToFieldErrors, useFlowText } from "@/app/(auth)/_components/flow-text";
import { checkSlugAction, completeOnboardingAction } from "../actions";

const STEP_KEYS = ["business", "category", "channels", "region", "contact", "delivery", "product"] as const;

const CATEGORY_ICONS: Record<Category, LucideIcon> = {
  food: UtensilsCrossed,
  desserts: CakeSlice,
  perfume: SprayCan,
  clothing: Shirt,
  flowers: Flower2,
  services: Wrench,
  handmade: Scissors,
  ecommerce: ShoppingBag,
  other: Palette,
};

const CHANNEL_ICONS: Record<SalesChannel, LucideIcon> = {
  instagram: Smartphone,
  whatsapp: MessageCircle,
  tiktok: Smartphone,
  snapchat: Smartphone,
  website: Globe,
  store: Store,
};

interface Draft {
  v: 1;
  values: OnboardingValues;
  step: number;
  slugTouched: boolean;
  prefixTouched: boolean;
}

const emptyProduct = () => ({ name: "", price: "", cost: "" });

function initialValues(): OnboardingValues {
  return { ...blankOnboarding(), product: emptyProduct() };
}

/** Reads a saved draft defensively (it may come from an older version of the wizard). */
function readDraft(key: string): Draft | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const d = JSON.parse(raw) as Partial<Draft>;
    if (d.v !== 1 || !d.values || typeof d.values !== "object") return null;
    const base = initialValues();
    const values: OnboardingValues = {
      ...base,
      ...d.values,
      channels: Array.isArray(d.values.channels) ? d.values.channels.filter((c) => (SALES_CHANNELS as readonly string[]).includes(c)) : [],
      zones: { ...base.zones, ...(d.values.zones ?? {}) },
      slots: Array.isArray(d.values.slots) ? d.values.slots.filter((s) => typeof s === "string").slice(0, MAX_SLOTS) : [],
      product: d.values.product === null ? null : { ...emptyProduct(), ...(d.values.product ?? {}) },
    };
    const step = Math.min(Math.max(Number(d.step) || 1, 1), ONBOARDING_STEPS);
    return { v: 1, values, step, slugTouched: Boolean(d.slugTouched), prefixTouched: Boolean(d.prefixTouched) };
  } catch {
    return null;
  }
}

/** Only the errors that belong to the given step. */
function stepErrors(values: OnboardingValues, step: number): Record<string, string> {
  const res = onboardingSchema.safeParse(values);
  if (res.success) return {};
  const own = STEP_FIELDS[step] ?? [];
  return issuesToFieldErrors(res.error.issues.filter((i) => own.includes(String(i.path[0]))));
}

const fieldId = (key: string) => `onb-${key.replace(/\./g, "-")}`;

export function OnboardingWizard({
  userId,
  year,
  trialDays,
}: {
  userId: string;
  year: number;
  /** Days of the free trial that finishing starts, or null when the owner already had one. */
  trialDays: number | null;
}) {
  const t = useTranslations("onboarding");
  const tc = useTranslations("statuses.category");
  const tch = useTranslations("statuses.channel");
  const tg = useTranslations("statuses.governorate");
  const tcommon = useTranslations("common");
  const { error: errorText, field } = useFlowText();
  const locale = useLocale();
  const router = useRouter();
  const storageKey = `daftar-onboarding:${userId}`;

  const [ready, setReady] = useState(false);
  const [restored, setRestored] = useState(false);
  const [values, setValues] = useState<OnboardingValues>(initialValues);
  const [step, setStep] = useState(1);
  const [slugTouched, setSlugTouched] = useState(false);
  const [prefixTouched, setPrefixTouched] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [slugCheck, setSlugCheck] = useState<{ slug: string; available: boolean; suggestion: string | null } | null>(null);
  const [logo, setLogo] = useState<{ file: File; url: string } | null>(null);
  const [newSlot, setNewSlot] = useState("");
  const [pending, start] = useTransition();
  const [checking, startCheck] = useTransition();
  const logoInput = useRef<HTMLInputElement>(null);

  // Restore a draft saved on this device (browser-only, after hydration).
  useEffect(() => {
    const draft = readDraft(storageKey);
    if (draft) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- restoring a device-local draft after mount
      setValues(draft.values);
      setStep(draft.step);
      setSlugTouched(draft.slugTouched);
      setPrefixTouched(draft.prefixTouched);
      setRestored(draft.step > 1 || Boolean(draft.values.name));
    }
    setReady(true);
  }, [storageKey]);

  // Save progress on every change.
  useEffect(() => {
    if (!ready) return;
    const draft: Draft = { v: 1, values, step, slugTouched, prefixTouched };
    try {
      localStorage.setItem(storageKey, JSON.stringify(draft));
    } catch {
      // Private mode or full storage: the wizard still works, it just won't resume.
    }
  }, [ready, storageKey, values, step, slugTouched, prefixTouched]);

  // Release the logo preview URL.
  useEffect(() => () => {
    if (logo) URL.revokeObjectURL(logo.url);
  }, [logo]);

  // Check the slug a moment after typing stops.
  useEffect(() => {
    if (!ready || step !== 1 || !isValidSlug(values.slug)) return;
    if (slugCheck?.slug === values.slug) return;
    const slug = values.slug;
    const timer = setTimeout(() => {
      startCheck(async () => {
        const res = await checkSlugAction(slug);
        if (res.ok && res.data.valid) setSlugCheck({ slug, available: res.data.available, suggestion: res.data.suggestion });
      });
    }, 450);
    return () => clearTimeout(timer);
  }, [ready, step, values.slug, slugCheck?.slug]);

  const set = <K extends keyof OnboardingValues>(key: K, value: OnboardingValues[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => {
      if (!Object.keys(e).some((k) => k === key || k.startsWith(`${String(key)}.`))) return e;
      return Object.fromEntries(Object.entries(e).filter(([k]) => k !== key && !k.startsWith(`${String(key)}.`)));
    });
  };

  const onName = (name: string) => {
    setValues((v) => {
      const next = { ...v, name };
      if (!slugTouched) next.slug = slugify(name);
      if (!prefixTouched) next.orderPrefix = suggestOrderPrefix(next.slug || slugify(name));
      return next;
    });
    setErrors((e) => (e.name || e.slug ? { ...e, name: "", slug: "" } : e));
  };

  const onSlug = (raw: string) => {
    const slug = raw.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 40);
    setSlugTouched(true);
    setValues((v) => ({ ...v, slug, orderPrefix: prefixTouched ? v.orderPrefix : suggestOrderPrefix(slug) }));
    setErrors((e) => (e.slug ? { ...e, slug: "" } : e));
  };

  const onCountry = (country: CountryCode) => {
    const d = countryDefaults(country);
    setValues((v) => ({ ...v, country, currency: d.currency, timezone: d.timezone }));
  };

  const goTo = (next: number) => {
    setStep(next);
    setErrors({});
    setFormError(null);
    requestAnimationFrame(() => {
      document.getElementById("onb-step-title")?.focus();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  };

  const slugStatus: "idle" | "checking" | "available" | "taken" =
    !isValidSlug(values.slug) ? "idle" : slugCheck?.slug === values.slug ? (slugCheck.available ? "available" : "taken") : "checking";

  const submitAll = () => {
    const check = onboardingSchema.safeParse(values);
    if (!check.success) {
      const fe = issuesToFieldErrors(check.error.issues);
      const first = Object.keys(fe)[0] ?? "name";
      const target = stepOfField(first);
      setStep(target);
      const own = Object.fromEntries(Object.entries(fe).filter(([k]) => stepOfField(k) === target));
      setErrors(own);
      focusFirstError(own, fieldId);
      return;
    }
    const fd = new FormData();
    fd.set("payload", JSON.stringify(values));
    if (logo) fd.set("logo", logo.file);
    setFormError(null);
    start(async () => {
      const res = await completeOnboardingAction(fd);
      if (!res.ok) {
        const fe = res.fieldErrors ?? {};
        const keys = Object.keys(fe);
        if (keys.length > 0) {
          const target = keys.some((k) => k === "logo") ? 5 : stepOfField(keys[0]!);
          const own = Object.fromEntries(Object.entries(fe).filter(([k]) => (k === "logo" ? 5 : stepOfField(k)) === target));
          setStep(target);
          setErrors(own);
          if (own.slug === "slugTaken") setSlugCheck({ slug: values.slug, available: false, suggestion: null });
          focusFirstError(own, fieldId);
        }
        if (keys.length === 0 || res.error !== "validation") setFormError(res.error);
        return;
      }
      try {
        localStorage.removeItem(storageKey);
      } catch {
        // ignore
      }
      toast.success(t("done.toast"), { description: res.data.trialStarted && trialDays ? t("done.trialStarted", { days: trialDays }) : undefined });
      if (logo && !res.data.logoSaved) toast.warning(t("done.logoFailed"));
      router.replace("/app/dashboard");
      router.refresh();
    });
  };

  const onNext = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (pending) return;
    const fe = stepErrors(values, step);
    if (step === 1 && !fe.slug && slugCheck?.slug === values.slug && !slugCheck.available) fe.slug = "slugTaken";
    if (Object.keys(fe).length > 0) {
      setErrors(fe);
      focusFirstError(fe, fieldId);
      return;
    }
    if (step === 1 && slugCheck?.slug !== values.slug) {
      // Not checked yet (fast typist): check now, then continue.
      const slug = values.slug;
      startCheck(async () => {
        const res = await checkSlugAction(slug);
        if (!res.ok) {
          setFormError(res.error);
          return;
        }
        setSlugCheck({ slug, available: res.data.available, suggestion: res.data.suggestion });
        if (!res.data.available) {
          setErrors({ slug: "slugTaken" });
          focusFirstError({ slug: "x" }, fieldId);
          return;
        }
        goTo(2);
      });
      return;
    }
    if (step < ONBOARDING_STEPS) goTo(step + 1);
    else submitAll();
  };

  const startOver = () => {
    try {
      localStorage.removeItem(storageKey);
    } catch {
      // ignore
    }
    setValues(initialValues());
    setSlugTouched(false);
    setPrefixTouched(false);
    setSlugCheck(null);
    setRestored(false);
    if (logo) setLogo(null);
    goTo(1);
  };

  const onLogo = (file: File | undefined) => {
    if (!file) return;
    if (file.size > LOGO_MAX_BYTES) {
      setErrors((e) => ({ ...e, logo: "logoTooLarge" }));
      return;
    }
    if (!(LOGO_TYPES as readonly string[]).includes(file.type)) {
      setErrors((e) => ({ ...e, logo: "logoType" }));
      return;
    }
    setErrors((e) => ({ ...e, logo: "" }));
    setLogo({ file, url: URL.createObjectURL(file) });
  };

  const addSlot = (slot: string) => {
    const s = slot.trim();
    if (!s || values.slots.includes(s)) return;
    if (values.slots.length >= MAX_SLOTS) {
      setErrors((e) => ({ ...e, slots: "tooManySlots" }));
      return;
    }
    set("slots", [...values.slots, s]);
    setNewSlot("");
  };

  const err = (k: string) => (errors[k] ? field(errors[k]) : null);
  const desc = (k: string, hint = false) => (errors[k] || hint ? `${fieldId(k)}-desc` : undefined);
  const stepKey = STEP_KEYS[step - 1]!;
  const prefixExample = `${values.orderPrefix || "DF"}-${year}-0001`;
  const remainingSuggestions = useMemo(() => SUGGESTED_SLOTS.filter((s) => !values.slots.includes(s)), [values.slots]);

  if (!ready) {
    return (
      <Card aria-busy="true">
        <CardContent className="flex flex-col gap-4">
          <Skeleton className="h-2 w-full" />
          <Skeleton className="h-6 w-1/2" />
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <form onSubmit={onNext} noValidate>
        <CardContent className="flex flex-col gap-5">
          {/* Progress */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-3 text-xs text-muted">
              <span>{t("progress", { step, total: ONBOARDING_STEPS })}</span>
              {restored ? (
                <button type="button" onClick={startOver} className="inline-flex min-h-11 items-center px-1 font-medium text-primary underline-offset-4 hover:underline">
                  {t("nav.startOver")}
                </button>
              ) : null}
            </div>
            <div
              role="progressbar"
              aria-label={t("progressLabel")}
              aria-valuemin={1}
              aria-valuemax={ONBOARDING_STEPS}
              aria-valuenow={step}
              aria-valuetext={t("progress", { step, total: ONBOARDING_STEPS })}
              className="flex gap-1"
            >
              {STEP_KEYS.map((k, i) => (
                <span key={k} className={cn("h-1.5 flex-1 rounded-full transition-colors", i < step ? "bg-primary" : "bg-surface-2")} />
              ))}
            </div>
          </div>

          {restored ? <p className="rounded-md bg-info-soft px-3 py-2 text-sm text-info">{t("restored")}</p> : null}

          <div>
            <h2 id="onb-step-title" tabIndex={-1} className="text-lg font-semibold outline-none">
              {t(`steps.${stepKey}`)}
            </h2>
            <p className="mt-1 text-sm text-muted">{t(`hints.${stepKey}`)}</p>
          </div>

          {formError ? (
            <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-text">
              {errorText(formError)}
            </p>
          ) : null}

          {step === 1 ? (
            <div className="flex flex-col gap-4">
              <Field label={t("fields.name")} htmlFor={fieldId("name")} error={err("name")}>
                <Input
                  id={fieldId("name")}
                  value={values.name}
                  onChange={(e) => onName(e.target.value)}
                  placeholder={t("fields.namePlaceholder")}
                  autoComplete="organization"
                  maxLength={120}
                  required
                  autoFocus
                  aria-invalid={Boolean(errors.name)}
                  aria-describedby={desc("name")}
                />
              </Field>
              <Field
                label={t("fields.slug")}
                htmlFor={fieldId("slug")}
                error={err("slug")}
                hint={t("fields.slugHint")}
              >
                <div className="relative" dir="ltr">
                  <Input
                    id={fieldId("slug")}
                    value={values.slug}
                    onChange={(e) => onSlug(e.target.value)}
                    dir="ltr"
                    inputMode="url"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    autoComplete="off"
                    maxLength={40}
                    required
                    className="num pe-24"
                    aria-invalid={Boolean(errors.slug) || slugStatus === "taken"}
                    aria-describedby={`${fieldId("slug")}-desc ${fieldId("slug")}-status`}
                  />
                  <span id={`${fieldId("slug")}-status`} aria-live="polite" className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-xs">
                    {slugStatus === "checking" || checking ? (
                      <span className="text-muted">{t("fields.slugChecking")}</span>
                    ) : slugStatus === "available" ? (
                      <span className="inline-flex items-center gap-1 text-success">
                        <Check className="size-3.5" aria-hidden />
                        {t("fields.slugAvailable")}
                      </span>
                    ) : slugStatus === "taken" && !errors.slug ? (
                      <span className="text-danger-text">{field("slugTaken")}</span>
                    ) : null}
                  </span>
                </div>
              </Field>
              {slugStatus === "taken" && slugCheck?.suggestion ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="self-start"
                  onClick={() => {
                    const s = slugCheck.suggestion!;
                    onSlug(s);
                    setSlugCheck({ slug: s, available: true, suggestion: null });
                  }}
                >
                  {t("fields.slugUseSuggestion", { slug: slugCheck.suggestion })}
                </Button>
              ) : null}
            </div>
          ) : null}

          {step === 2 ? (
            <fieldset className="flex flex-col gap-2">
              <legend className="sr-only">{t("steps.category")}</legend>
              {errors.category ? (
                <p id={`${fieldId("category")}-desc`} role="alert" className="text-sm text-danger-text">
                  {err("category")}
                </p>
              ) : null}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {CATEGORIES.map((c, i) => {
                  const Icon = CATEGORY_ICONS[c];
                  return (
                    <label
                      key={c}
                      className="flex min-h-20 cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-border bg-surface p-3 text-center text-sm font-medium transition-colors hover:bg-surface-2 has-[:checked]:border-primary has-[:checked]:bg-primary-soft has-[:checked]:text-primary-soft-foreground has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring"
                    >
                      <input
                        type="radio"
                        name="category"
                        value={c}
                        id={i === 0 ? fieldId("category") : undefined}
                        checked={values.category === c}
                        onChange={() => set("category", c)}
                        className="sr-only"
                        aria-describedby={i === 0 ? desc("category") : undefined}
                      />
                      <Icon className="size-5" aria-hidden />
                      {tc(c)}
                    </label>
                  );
                })}
              </div>
            </fieldset>
          ) : null}

          {step === 3 ? (
            <fieldset>
              <legend className="sr-only">{t("steps.channels")}</legend>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {SALES_CHANNELS.map((c, i) => {
                  const Icon = CHANNEL_ICONS[c];
                  const on = values.channels.includes(c);
                  return (
                    <label
                      key={c}
                      className="flex min-h-14 cursor-pointer items-center gap-2 rounded-lg border border-border bg-surface px-3 text-sm font-medium transition-colors hover:bg-surface-2 has-[:checked]:border-primary has-[:checked]:bg-primary-soft has-[:checked]:text-primary-soft-foreground has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring"
                    >
                      <input
                        type="checkbox"
                        id={i === 0 ? fieldId("channels") : undefined}
                        checked={on}
                        onChange={() => set("channels", on ? values.channels.filter((x) => x !== c) : [...values.channels, c])}
                        className="sr-only"
                      />
                      <Icon className="size-4 shrink-0" aria-hidden />
                      <span className="flex-1">{tch(c)}</span>
                      {on ? <Check className="size-4 shrink-0" aria-hidden /> : null}
                    </label>
                  );
                })}
              </div>
            </fieldset>
          ) : null}

          {step === 4 ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t("fields.country")} htmlFor={fieldId("country")} error={err("country")}>
                <NativeSelect
                  id={fieldId("country")}
                  value={values.country}
                  onChange={(e) => onCountry(e.target.value as CountryCode)}
                  autoComplete="country"
                >
                  {COUNTRIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {t(`countries.${c.code}`)}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field label={t("fields.currency")} htmlFor={fieldId("currency")} error={err("currency")}>
                <NativeSelect id={fieldId("currency")} value={values.currency} onChange={(e) => set("currency", e.target.value as OnboardingValues["currency"])}>
                  {CURRENCY_CODES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field label={t("fields.timezone")} htmlFor={fieldId("timezone")} error={err("timezone")}>
                <NativeSelect id={fieldId("timezone")} value={values.timezone} onChange={(e) => set("timezone", e.target.value)} dir="ltr">
                  {TIMEZONES.map((z) => (
                    <option key={z} value={z}>
                      {z}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field
                label={t("fields.orderPrefix")}
                htmlFor={fieldId("orderPrefix")}
                error={err("orderPrefix")}
                hint={t("fields.orderPrefixHint", { example: prefixExample })}
              >
                <Input
                  id={fieldId("orderPrefix")}
                  value={values.orderPrefix}
                  onChange={(e) => {
                    setPrefixTouched(true);
                    set("orderPrefix", e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6));
                  }}
                  dir="ltr"
                  autoCapitalize="characters"
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={6}
                  className="num"
                  aria-invalid={Boolean(errors.orderPrefix)}
                  aria-describedby={desc("orderPrefix", true)}
                />
              </Field>
            </div>
          ) : null}

          {step === 5 ? (
            <div className="flex flex-col gap-4">
              <Field label={t("fields.phone")} htmlFor={fieldId("phone")} error={err("phone")} hint={t("fields.phoneHint")} optional={tcommon("optional")}>
                <Input
                  id={fieldId("phone")}
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  dir="ltr"
                  className="num"
                  maxLength={40}
                  value={values.phone}
                  onChange={(e) => set("phone", e.target.value)}
                  aria-invalid={Boolean(errors.phone)}
                  aria-describedby={desc("phone", true)}
                />
              </Field>
              <Field label={t("fields.instagram")} htmlFor={fieldId("instagram")} error={err("instagram")} hint={t("fields.instagramHint")} optional={tcommon("optional")}>
                <div className="relative" dir="ltr">
                  <span className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden>
                    @
                  </span>
                  <Input
                    id={fieldId("instagram")}
                    dir="ltr"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    autoComplete="off"
                    maxLength={200}
                    className="ps-8 text-start"
                    value={values.instagram}
                    onChange={(e) => set("instagram", e.target.value)}
                    aria-invalid={Boolean(errors.instagram)}
                    aria-describedby={desc("instagram", true)}
                  />
                </div>
              </Field>
              <Field label={t("fields.logo")} htmlFor={fieldId("logo")} error={err("logo")} hint={t("fields.logoHint")} optional={tcommon("optional")}>
                <div className="flex items-center gap-3">
                  <span className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-surface-2">
                    {logo ? (
                      // eslint-disable-next-line @next/next/no-img-element -- local blob preview
                      <img src={logo.url} alt={t("fields.logoPreview")} className="size-full object-cover" />
                    ) : (
                      <ImagePlus className="size-6 text-muted" aria-hidden />
                    )}
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <input
                      ref={logoInput}
                      id={fieldId("logo")}
                      type="file"
                      accept={LOGO_TYPES.join(",")}
                      className="sr-only"
                      onChange={(e) => {
                        onLogo(e.target.files?.[0]);
                        e.target.value = "";
                      }}
                      aria-describedby={desc("logo", true)}
                    />
                    <Button type="button" variant="outline" size="sm" onClick={() => logoInput.current?.click()}>
                      {logo ? t("fields.logoChange") : t("fields.logoChoose")}
                    </Button>
                    {logo ? (
                      <Button type="button" variant="ghost" size="sm" onClick={() => setLogo(null)}>
                        {t("fields.logoRemove")}
                      </Button>
                    ) : null}
                  </div>
                </div>
              </Field>
            </div>
          ) : null}

          {step === 6 ? (
            <div className="flex flex-col gap-6">
              <fieldset className="flex flex-col gap-3">
                <legend className="mb-2 text-sm font-semibold">{t("fields.zones")}</legend>
                {values.country === "KW" ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {GOVERNORATES.map((g: Governorate) => (
                      <Field key={g} label={tg(g)} htmlFor={fieldId(`zones.${g}`)} error={err(`zones.${g}`)} optional={tcommon("optional")}>
                        <MoneyInput
                          id={fieldId(`zones.${g}`)}
                          currency={values.currency}
                          locale={locale}
                          value={values.zones[g] ?? ""}
                          onChange={(e) => set("zones", { ...values.zones, [g]: e.target.value })}
                          aria-label={t("fields.zoneFee", { governorate: tg(g) })}
                          aria-invalid={Boolean(errors[`zones.${g}`])}
                          aria-describedby={desc(`zones.${g}`)}
                        />
                      </Field>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-muted">{t("fields.zonesOutsideKuwait")}</p>
                )}
              </fieldset>

              <fieldset className="flex flex-col gap-3">
                <legend className="mb-1 text-sm font-semibold">{t("fields.slots")}</legend>
                <p id={`${fieldId("slots")}-hint`} className="text-xs text-muted">
                  {t("fields.slotsHint")}
                </p>
                {values.slots.length > 0 ? (
                  <ul className="flex flex-wrap gap-2">
                    {values.slots.map((s) => (
                      <li key={s} className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-2 ps-3 text-sm">
                        <span className="num" dir="ltr">
                          {s}
                        </span>
                        <button
                          type="button"
                          onClick={() => set("slots", values.slots.filter((x) => x !== s))}
                          className="inline-flex size-11 items-center justify-center rounded-full text-muted hover:text-foreground"
                          aria-label={t("fields.slotRemove", { slot: s })}
                        >
                          <X className="size-4" aria-hidden />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <div className="flex gap-2">
                  <Input
                    id={fieldId("slots")}
                    value={newSlot}
                    onChange={(e) => setNewSlot(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addSlot(newSlot);
                      }
                    }}
                    placeholder="10:00-12:00"
                    dir="ltr"
                    maxLength={40}
                    autoComplete="off"
                    className="num flex-1"
                    aria-label={t("fields.slotNew")}
                    aria-invalid={Boolean(errors.slots)}
                    aria-describedby={[`${fieldId("slots")}-hint`, errors.slots ? `${fieldId("slots")}-desc` : null].filter(Boolean).join(" ")}
                  />
                  <Button type="button" variant="outline" onClick={() => addSlot(newSlot)} disabled={!newSlot.trim()}>
                    <Plus aria-hidden />
                    {t("fields.slotAdd")}
                  </Button>
                </div>
                {errors.slots ? (
                  <p id={`${fieldId("slots")}-desc`} role="alert" className="text-sm text-danger-text">
                    {err("slots")}
                  </p>
                ) : null}
                {remainingSuggestions.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-muted">{t("fields.slotSuggestions")}</span>
                    {remainingSuggestions.map((s) => (
                      <Button key={s} type="button" variant="ghost" size="sm" onClick={() => addSlot(s)} className="border border-dashed border-border">
                        <Plus aria-hidden />
                        <span className="num" dir="ltr">
                          {s}
                        </span>
                      </Button>
                    ))}
                  </div>
                ) : null}
              </fieldset>
            </div>
          ) : null}

          {step === 7 ? (
            values.product === null ? (
              <div className="flex flex-col items-start gap-3 rounded-lg border border-dashed border-border p-4">
                <p className="text-sm text-muted">{t("fields.productSkipped")}</p>
                <Button type="button" variant="outline" size="sm" onClick={() => set("product", emptyProduct())}>
                  <Plus aria-hidden />
                  {t("fields.productAdd")}
                </Button>
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                <Field label={t("fields.productName")} htmlFor={fieldId("product.name")} error={err("product.name")}>
                  <Input
                    id={fieldId("product.name")}
                    value={values.product.name}
                    onChange={(e) => set("product", { ...values.product!, name: e.target.value })}
                    placeholder={t("fields.productNamePlaceholder")}
                    maxLength={120}
                    autoComplete="off"
                    aria-invalid={Boolean(errors["product.name"])}
                    aria-describedby={desc("product.name")}
                  />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label={t("fields.productPrice")} htmlFor={fieldId("product.price")} error={err("product.price")}>
                    <MoneyInput
                      id={fieldId("product.price")}
                      currency={values.currency}
                      locale={locale}
                      value={values.product.price}
                      onChange={(e) => set("product", { ...values.product!, price: e.target.value })}
                      aria-invalid={Boolean(errors["product.price"])}
                      aria-describedby={desc("product.price")}
                    />
                  </Field>
                  <Field
                    label={t("fields.productCost")}
                    htmlFor={fieldId("product.cost")}
                    error={err("product.cost")}
                    hint={t("fields.productCostHint")}
                    optional={tcommon("optional")}
                  >
                    <MoneyInput
                      id={fieldId("product.cost")}
                      currency={values.currency}
                      locale={locale}
                      value={values.product.cost}
                      onChange={(e) => set("product", { ...values.product!, cost: e.target.value })}
                      aria-invalid={Boolean(errors["product.cost"])}
                      aria-describedby={desc("product.cost", true)}
                    />
                  </Field>
                </div>
                <Button type="button" variant="link" size="sm" className="self-start px-0" onClick={() => set("product", null)}>
                  {t("fields.productSkip")}
                </Button>
              </div>
            )
          ) : null}
        </CardContent>

        <CardFooter className="justify-between">
          <Button type="button" variant="ghost" onClick={() => goTo(step - 1)} disabled={step === 1 || pending} className={cn(step === 1 && "invisible")}>
            <ArrowRight className="ltr:rotate-180" aria-hidden />
            {t("nav.back")}
          </Button>
          <div className="flex items-center gap-2">
            <Button type="submit" loading={pending || (step === 1 && checking)}>
              {step === ONBOARDING_STEPS ? t("nav.finish") : t("nav.next")}
              {step === ONBOARDING_STEPS ? null : <ArrowRight className="rtl:rotate-180" aria-hidden />}
            </Button>
          </div>
        </CardFooter>
      </form>
    </Card>
  );
}
