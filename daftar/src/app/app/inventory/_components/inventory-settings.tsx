"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { updateInventorySettingsAction } from "../actions";

/** Business-wide stock tracking switch and when orders take stock (business.manage only). */
export function InventorySettings({ enabled, deductOn }: { enabled: boolean; deductOn: "confirmed" | "completed" }) {
  const t = useTranslations("inventory.settings");
  const te = useTranslations("errors");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [value, setValue] = useState({ enabled, deductOn });
  const dirty = value.enabled !== enabled || value.deductOn !== deductOn;

  const save = () =>
    start(async () => {
      try {
        const res = await updateInventorySettingsAction(value);
        if (!res.ok) {
          toast.error(te(res.error));
          return;
        }
        toast.success(res.data.enabled ? t("enabledToast") : t("disabledToast"));
        router.refresh();
      } catch {
        toast.error(te("network"));
      }
    });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <Label htmlFor="inventory-enabled">{t("enable")}</Label>
        <Switch id="inventory-enabled" checked={value.enabled} onCheckedChange={(v) => setValue({ ...value, enabled: v })} />
      </div>
      <fieldset disabled={!value.enabled} className="flex flex-col gap-2 disabled:opacity-60">
        <legend className="mb-2 text-sm font-medium">{t("deductOn")}</legend>
        {(["confirmed", "completed"] as const).map((d) => (
          <label
            key={d}
            className={cn(
              "flex min-h-11 cursor-pointer items-start gap-3 rounded-md border px-3 py-2.5",
              value.deductOn === d ? "border-primary bg-primary-soft/50" : "border-border-strong",
            )}
          >
            <input
              type="radio"
              name="deduct-on"
              value={d}
              checked={value.deductOn === d}
              onChange={() => setValue({ ...value, deductOn: d })}
              className="mt-1 size-4 accent-primary"
            />
            <span>
              <span className="block text-sm font-medium">{t(`deduct.${d}`)}</span>
              <span className="block text-xs text-muted">{t(`deductHint.${d}`)}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <p className="text-xs text-muted">{t("fromNowOn")}</p>
      {dirty ? (
        <Button onClick={save} loading={pending} className="self-start">
          {value.enabled && !enabled ? t("turnOn") : t("save")}
        </Button>
      ) : null}
    </div>
  );
}
