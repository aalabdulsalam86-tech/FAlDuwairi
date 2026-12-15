"use client";

import { useId } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Field, Input, NativeSelect } from "@/components/ui/input";
import { AREAS, GOVERNORATES, isGovernorate } from "@/lib/kuwait/areas";
import type { AddressValues } from "./form-values";

const SHORT_FIELDS = ["block", "street", "avenue", "building", "floor", "apartment"] as const;

/** Kuwaiti address fields (controlled). `error(path)` returns a translated message for "address.<field>" paths. */
export function AddressFields({
  value,
  onChange,
  error,
  prefix = "address",
  withLabel = false,
}: {
  value: AddressValues;
  onChange: (next: AddressValues) => void;
  error: (path: string) => string | null;
  prefix?: string;
  withLabel?: boolean;
}) {
  const t = useTranslations("customers.address");
  const ts = useTranslations("statuses");
  const locale = useLocale();
  const uid = useId();
  const id = (k: string) => `${prefix}-${k}-${uid}`;
  const set = (k: keyof AddressValues, v: string) => onChange({ ...value, [k]: v });
  const areas = isGovernorate(value.governorate) ? AREAS[value.governorate] : GOVERNORATES.flatMap((g) => AREAS[g]);

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {withLabel ? (
        <Field label={t("label")} htmlFor={id("label")} className="col-span-2 sm:col-span-3" error={error("label")}>
          <Input id={id("label")} value={value.label} maxLength={40} placeholder={t("labelPlaceholder")} onChange={(e) => set("label", e.target.value)} />
        </Field>
      ) : null}
      <Field label={t("governorate")} htmlFor={id("governorate")} error={error("address.governorate")}>
        <NativeSelect id={id("governorate")} value={value.governorate} onChange={(e) => onChange({ ...value, governorate: e.target.value, area: "" })}>
          <option value="">—</option>
          {GOVERNORATES.map((g) => (
            <option key={g} value={g}>
              {ts(`governorate.${g}`)}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field label={t("area")} htmlFor={id("area")} error={error("address.area")}>
        <Input
          id={id("area")}
          list={id("areas")}
          autoComplete="off"
          maxLength={80}
          value={value.area}
          onChange={(e) => set("area", e.target.value)}
        />
        <datalist id={id("areas")}>
          {areas.map((a) => (
            <option key={a.slug} value={locale === "ar" ? a.ar : a.en} />
          ))}
        </datalist>
      </Field>
      {SHORT_FIELDS.map((k) => (
        <Field key={k} label={t(k)} htmlFor={id(k)} error={error(`address.${k}`)}>
          <Input
            id={id(k)}
            value={value[k]}
            maxLength={k === "street" ? 80 : 40}
            inputMode={k === "block" || k === "floor" ? "numeric" : undefined}
            onChange={(e) => set(k, e.target.value)}
          />
        </Field>
      ))}
      <Field label={t("paciNumber")} htmlFor={id("paci")} error={error("address.paciNumber")}>
        <Input id={id("paci")} inputMode="numeric" dir="ltr" className="num" maxLength={16} value={value.paciNumber} onChange={(e) => set("paciNumber", e.target.value)} />
      </Field>
      <Field label={t("landmark")} htmlFor={id("landmark")} className="col-span-2" error={error("address.landmark")}>
        <Input id={id("landmark")} maxLength={200} value={value.landmark} onChange={(e) => set("landmark", e.target.value)} />
      </Field>
      <Field label={t("mapsUrl")} htmlFor={id("maps")} className="col-span-2 sm:col-span-3" error={error("address.mapsUrl")}>
        <Input id={id("maps")} type="url" dir="ltr" placeholder="https://maps.app.goo.gl/…" value={value.mapsUrl} onChange={(e) => set("mapsUrl", e.target.value)} />
      </Field>
      <Field label={t("instructions")} htmlFor={id("instructions")} className="col-span-2 sm:col-span-3" error={error("address.instructions")}>
        <Input id={id("instructions")} maxLength={500} value={value.instructions} onChange={(e) => set("instructions", e.target.value)} />
      </Field>
    </div>
  );
}
