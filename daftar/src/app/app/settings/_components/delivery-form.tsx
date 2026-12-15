"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, NativeSelect } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { MoneyInput } from "@/components/app/money-input";
import { AREAS, GOVERNORATES, type Governorate } from "@/lib/kuwait/areas";
import { normalizeDigits } from "@/lib/money";
import { MAX_SLOTS } from "@/lib/validation/onboarding";
import { deliverySettingsSchema, MAX_ZONES, STOCK_DEDUCT_OPTIONS, WEEKDAYS } from "@/lib/validation/settings";
import { cn } from "@/lib/utils";
import { updateDeliveryAction } from "../actions";
import { useFlowForm } from "./use-flow-form";

export interface ZoneRow {
  key: string;
  governorate: Governorate;
  area: string;
  fee: string;
  isActive: boolean;
}

export interface DeliveryFormValues {
  slots: string[];
  maxOrdersPerDay: string;
  closedWeekdays: number[];
  stockDeductOn: (typeof STOCK_DEDUCT_OPTIONS)[number];
  zones: ZoneRow[];
}

let rowSeq = 0;
const newKey = () => `new-${++rowSeq}`;

export function DeliveryForm({ initial, currency, kuwait }: { initial: DeliveryFormValues; currency: string; kuwait: boolean }) {
  const t = useTranslations("settings.delivery");
  const tw = useTranslations("settings.weekdays");
  const tg = useTranslations("statuses.governorate");
  const tcommon = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const f = useFlowForm("dlv");
  const [values, setValues] = useState(initial);
  const [newSlot, setNewSlot] = useState("");
  const dirty = JSON.stringify(values) !== JSON.stringify(initial);

  const set = <K extends keyof DeliveryFormValues>(key: K, value: DeliveryFormValues[K]) => setValues((v) => ({ ...v, [key]: value }));
  const setZone = (i: number, patch: Partial<ZoneRow>) => {
    setValues((v) => ({ ...v, zones: v.zones.map((z, j) => (j === i ? { ...z, ...patch } : z)) }));
    if (patch.fee !== undefined) f.clear(`zones.${i}.fee`);
    if (patch.area !== undefined || patch.governorate !== undefined) f.clear(`zones.${i}.area`);
  };

  const addSlot = (raw: string) => {
    const s = raw.trim();
    if (!s || values.slots.includes(s)) return;
    if (values.slots.length >= MAX_SLOTS) return f.setErrors({ slots: "tooManySlots" });
    set("slots", [...values.slots, s]);
    setNewSlot("");
    f.clear("slots");
  };

  const addZone = () => {
    const used = new Set(values.zones.filter((z) => !z.area).map((z) => z.governorate));
    const governorate = GOVERNORATES.find((g) => !used.has(g)) ?? GOVERNORATES[0];
    set("zones", [...values.zones, { key: newKey(), governorate, area: "", fee: "", isActive: true }]);
    requestAnimationFrame(() => document.getElementById(f.id(`zones.${values.zones.length}.governorate`))?.focus());
  };

  const payload = () => ({
    slots: values.slots,
    maxOrdersPerDay: values.maxOrdersPerDay.trim(),
    closedWeekdays: values.closedWeekdays,
    stockDeductOn: values.stockDeductOn,
    zones: values.zones.map((z) => ({ governorate: z.governorate, area: z.area || null, fee: z.fee, isActive: z.isActive })),
  });

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = payload();
    if (!f.check(deliverySettingsSchema(currency), raw)) return;
    f.run(
      () => updateDeliveryAction(raw),
      () => {
        toast.success(t("saved"));
        router.refresh();
      },
    );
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
        <CardContent className="flex flex-col gap-7">
          {/* Time slots */}
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-1 text-sm font-semibold">{t("slots")}</legend>
            <p id={`${f.id("slots")}-hint`} className="text-xs text-muted">
              {t("slotsHint")}
            </p>
            {values.slots.length > 0 ? (
              <ul className="flex flex-wrap gap-2">
                {values.slots.map((s) => (
                  <li key={s} className="inline-flex items-center rounded-full border border-border bg-surface-2 ps-3 text-sm">
                    <span className="num" dir="ltr">
                      {s}
                    </span>
                    <button
                      type="button"
                      onClick={() => set("slots", values.slots.filter((x) => x !== s))}
                      className="inline-flex size-11 items-center justify-center rounded-full text-muted hover:text-foreground"
                      aria-label={t("slotRemove", { slot: s })}
                    >
                      <X className="size-4" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">{t("noSlots")}</p>
            )}
            <div className="flex gap-2">
              <Input
                id={f.id("slots")}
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
                className="num flex-1 sm:max-w-60"
                aria-label={t("slotNew")}
                aria-invalid={Boolean(f.errors.slots)}
                aria-describedby={[`${f.id("slots")}-hint`, f.errors.slots ? `${f.id("slots")}-desc` : null].filter(Boolean).join(" ")}
              />
              <Button type="button" variant="outline" onClick={() => addSlot(newSlot)} disabled={!newSlot.trim()}>
                <Plus aria-hidden />
                {t("slotAdd")}
              </Button>
            </div>
            {f.errors.slots ? (
              <p id={`${f.id("slots")}-desc`} role="alert" className="text-sm text-danger-text">
                {f.err("slots")}
              </p>
            ) : null}
          </fieldset>

          {/* Capacity and closed days */}
          <fieldset className="flex flex-col gap-4">
            <legend className="mb-1 text-sm font-semibold">{t("capacity")}</legend>
            <Field label={t("maxOrders")} htmlFor={f.id("maxOrdersPerDay")} error={f.err("maxOrdersPerDay")} hint={t("maxOrdersHint")} optional={tcommon("optional")}>
              <Input
                id={f.id("maxOrdersPerDay")}
                inputMode="numeric"
                dir="ltr"
                className="num sm:max-w-40"
                maxLength={5}
                autoComplete="off"
                value={values.maxOrdersPerDay}
                onChange={(e) => {
                  set("maxOrdersPerDay", normalizeDigits(e.target.value).replace(/\D/g, ""));
                  f.clear("maxOrdersPerDay");
                }}
                aria-invalid={Boolean(f.errors.maxOrdersPerDay)}
                aria-describedby={f.describedBy("maxOrdersPerDay", true)}
              />
            </Field>
            <div className="flex flex-col gap-2">
              <p id={`${f.id("closedWeekdays")}-label`} className="text-sm font-medium">
                {t("closedDays")}
              </p>
              <div role="group" aria-labelledby={`${f.id("closedWeekdays")}-label`} aria-describedby={`${f.id("closedWeekdays")}-hint`} className="flex flex-wrap gap-2">
                {WEEKDAYS.map((d) => {
                  const on = values.closedWeekdays.includes(d);
                  return (
                    <label
                      key={d}
                      className={cn(
                        "inline-flex min-h-11 cursor-pointer items-center rounded-full border px-4 text-sm transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring",
                        on ? "border-warning bg-warning-soft text-warning-text" : "border-border hover:bg-surface-2",
                      )}
                    >
                      <input
                        type="checkbox"
                        className="sr-only"
                        checked={on}
                        onChange={() => set("closedWeekdays", on ? values.closedWeekdays.filter((x) => x !== d) : [...values.closedWeekdays, d].sort())}
                      />
                      {tw(String(d) as `${(typeof WEEKDAYS)[number]}`)}
                    </label>
                  );
                })}
              </div>
              <p id={`${f.id("closedWeekdays")}-hint`} className="text-xs text-muted">
                {t("closedDaysHint")}
              </p>
            </div>
          </fieldset>

          {/* Stock deduction */}
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-semibold">{t("stock")}</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {STOCK_DEDUCT_OPTIONS.map((o) => (
                <label
                  key={o}
                  className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-border p-3 transition-colors hover:bg-surface-2 has-[:checked]:border-primary has-[:checked]:bg-primary-soft/50"
                >
                  <input
                    type="radio"
                    name="stockDeductOn"
                    value={o}
                    checked={values.stockDeductOn === o}
                    onChange={() => set("stockDeductOn", o)}
                    className="mt-0.5 size-5 shrink-0 accent-primary"
                  />
                  <span>
                    <span className="block text-sm font-medium">{o === "confirmed" ? t("stockConfirmed") : t("stockCompleted")}</span>
                    <span className="block text-xs text-muted">{o === "confirmed" ? t("stockConfirmedHint") : t("stockCompletedHint")}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          {/* Delivery fees */}
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-1 text-sm font-semibold">{t("zones")}</legend>
            {kuwait ? (
              <>
                <p className="text-xs text-muted">{t("zonesHint")}</p>
                {values.zones.length === 0 ? <p className="rounded-md border border-dashed border-border p-4 text-sm text-muted">{t("noZones")}</p> : null}
                <ul className="flex flex-col gap-3">
                  {values.zones.map((z, i) => (
                    <li key={z.key} className="rounded-lg border border-border p-3">
                      <fieldset className="grid grid-cols-2 gap-3 sm:grid-cols-[1fr_1fr_9rem_auto_auto] sm:items-end">
                        <legend className="sr-only">{t("zoneRow", { number: i + 1 })}</legend>
                        <Field label={t("governorate")} htmlFor={f.id(`zones.${i}.governorate`)}>
                          <NativeSelect
                            id={f.id(`zones.${i}.governorate`)}
                            value={z.governorate}
                            onChange={(e) => setZone(i, { governorate: e.target.value as Governorate, area: "" })}
                          >
                            {GOVERNORATES.map((g) => (
                              <option key={g} value={g}>
                                {tg(g)}
                              </option>
                            ))}
                          </NativeSelect>
                        </Field>
                        <Field label={t("area")} htmlFor={f.id(`zones.${i}.area`)} error={f.err(`zones.${i}.area`)}>
                          <NativeSelect
                            id={f.id(`zones.${i}.area`)}
                            value={z.area}
                            onChange={(e) => setZone(i, { area: e.target.value })}
                            aria-invalid={Boolean(f.errors[`zones.${i}.area`])}
                            aria-describedby={f.describedBy(`zones.${i}.area`)}
                          >
                            <option value="">{t("allAreas")}</option>
                            {z.area && !AREAS[z.governorate].some((a) => a.slug === z.area) ? <option value={z.area}>{z.area}</option> : null}
                            {AREAS[z.governorate].map((a) => (
                              <option key={a.slug} value={a.slug}>
                                {locale === "ar" ? a.ar : a.en}
                              </option>
                            ))}
                          </NativeSelect>
                        </Field>
                        <Field label={t("fee")} htmlFor={f.id(`zones.${i}.fee`)} error={f.err(`zones.${i}.fee`)} className="col-span-2 sm:col-span-1">
                          <MoneyInput
                            id={f.id(`zones.${i}.fee`)}
                            currency={currency}
                            locale={locale}
                            value={z.fee}
                            onChange={(e) => setZone(i, { fee: e.target.value })}
                            aria-invalid={Boolean(f.errors[`zones.${i}.fee`])}
                            aria-describedby={f.describedBy(`zones.${i}.fee`)}
                          />
                        </Field>
                        <div className="flex min-h-11 items-center gap-2">
                          <Switch
                            id={f.id(`zones.${i}.isActive`)}
                            checked={z.isActive}
                            onCheckedChange={(v) => setZone(i, { isActive: v })}
                          />
                          <label htmlFor={f.id(`zones.${i}.isActive`)} className="text-sm">
                            {t("active")}
                          </label>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="justify-self-end text-danger-text"
                          aria-label={t("removeZone")}
                          onClick={() => set("zones", values.zones.filter((_, j) => j !== i))}
                        >
                          <Trash2 aria-hidden />
                        </Button>
                      </fieldset>
                    </li>
                  ))}
                </ul>
                {values.zones.length < MAX_ZONES ? (
                  <Button type="button" variant="outline" className="self-start" onClick={addZone}>
                    <Plus aria-hidden />
                    {t("addZone")}
                  </Button>
                ) : null}
              </>
            ) : (
              <p className="text-sm text-muted">{t("zonesOutsideKuwait")}</p>
            )}
          </fieldset>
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
