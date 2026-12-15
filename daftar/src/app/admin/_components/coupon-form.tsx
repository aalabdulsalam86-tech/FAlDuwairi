"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Dialog, DialogContent } from "@/components/ui/dialog";
import { Checkbox, Field, Input, NativeSelect } from "@/components/ui/input";
import { MoneyInput } from "@/components/app/money-input";
import { couponActiveAction, deleteCouponAction, saveCouponAction } from "../actions";
import { useAdminErrors } from "./use-admin-errors";

export interface CouponFormValues {
  code: string;
  kind: "percent" | "amount";
  percentOff: string;
  amountOff: string;
  duration: "once" | "repeating" | "forever";
  durationMonths: string;
  plans: string[];
  validFrom: string;
  validUntil: string;
  maxRedemptions: string;
  isActive: boolean;
}

const EMPTY: CouponFormValues = {
  code: "",
  kind: "percent",
  percentOff: "",
  amountOff: "",
  duration: "once",
  durationMonths: "",
  plans: [],
  validFrom: "",
  validUntil: "",
  maxRedemptions: "",
  isActive: true,
};

/** Create (no id) or edit a coupon in a dialog. Amounts are typed in KD and stored in fils (parseMoney). */
export function CouponDialog({ id, initial, plans }: { id?: string; initial?: CouponFormValues; plans: { id: string; name: string }[] }) {
  const t = useTranslations("admin.coupons");
  const tc = useTranslations("common");
  const errors = useAdminErrors();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<CouponFormValues>(initial ?? EMPTY);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const p = id ?? "new";
  const err = (k: string) => errors.field(fieldErrors[k]);
  const a11y = (k: string) => ({ "aria-invalid": fieldErrors[k] ? true : undefined, "aria-describedby": fieldErrors[k] ? `cp-${p}-${k}-desc` : undefined });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      setFieldErrors({});
      try {
        const res = await saveCouponAction(id ?? null, form);
        if (!res.ok) {
          if (res.fieldErrors) setFieldErrors(res.fieldErrors);
          toast.error(res.details?.constraint === "coupons_code_key" ? t("codeTaken") : errors.failure(res));
          return;
        }
        toast.success(t("saved"));
        setOpen(false);
        if (!id) setForm(EMPTY);
        router.refresh();
      } catch {
        toast.error(errors.network());
      }
    });
  };

  return (
    <>
      {id ? (
        <Button size="icon" variant="ghost" aria-label={t("editCode", { code: form.code })} onClick={() => setOpen(true)}>
          <Pencil />
        </Button>
      ) : (
        <Button onClick={() => setOpen(true)}>
          <Plus />
          {t("new")}
        </Button>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title={id ? t("edit") : t("new")} closeLabel={tc("close")}>
          <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
            <Field label={t("code")} htmlFor={`cp-${p}-code`} error={err("code")} hint={t("codeHint")}>
              <Input
                id={`cp-${p}-code`}
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                dir="ltr"
                className="num uppercase"
                maxLength={32}
                {...a11y("code")}
              />
            </Field>
            <Field label={t("kind")} htmlFor={`cp-${p}-kind`}>
              <NativeSelect id={`cp-${p}-kind`} value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as CouponFormValues["kind"] })}>
                <option value="percent">{t("kinds.percent")}</option>
                <option value="amount">{t("kinds.amount")}</option>
              </NativeSelect>
            </Field>
            {form.kind === "percent" ? (
              <Field label={t("percentOff")} htmlFor={`cp-${p}-percent`} error={err("percentOff")}>
                <Input id={`cp-${p}-percent`} inputMode="numeric" dir="ltr" className="num max-w-32" value={form.percentOff} onChange={(e) => setForm({ ...form, percentOff: e.target.value })} {...a11y("percentOff")} />
              </Field>
            ) : (
              <Field label={t("amountOff")} htmlFor={`cp-${p}-amount`} error={err("amountOff")}>
                <MoneyInput id={`cp-${p}-amount`} currency="KWD" locale="en" value={form.amountOff} onChange={(e) => setForm({ ...form, amountOff: e.target.value })} {...a11y("amountOff")} />
              </Field>
            )}
            <div className="grid grid-cols-2 gap-3">
              <Field label={t("duration")} htmlFor={`cp-${p}-duration`}>
                <NativeSelect id={`cp-${p}-duration`} value={form.duration} onChange={(e) => setForm({ ...form, duration: e.target.value as CouponFormValues["duration"] })}>
                  {(["once", "repeating", "forever"] as const).map((d) => (
                    <option key={d} value={d}>
                      {t(`durations.${d}`)}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              {form.duration === "repeating" ? (
                <Field label={t("durationMonths")} htmlFor={`cp-${p}-months`} error={err("durationMonths")}>
                  <Input id={`cp-${p}-months`} inputMode="numeric" dir="ltr" className="num" value={form.durationMonths} onChange={(e) => setForm({ ...form, durationMonths: e.target.value })} {...a11y("durationMonths")} />
                </Field>
              ) : null}
            </div>
            <fieldset className="flex flex-col gap-1">
              <legend className="text-sm font-medium">{t("plans")}</legend>
              <p className="text-xs text-muted">{t("plansHint")}</p>
              <div className="flex flex-wrap gap-3">
                {plans.map((pl) => (
                  <label key={pl.id} className="flex min-h-11 items-center gap-2 text-sm">
                    <Checkbox
                      checked={form.plans.includes(pl.id)}
                      onChange={(e) => setForm({ ...form, plans: e.target.checked ? [...form.plans, pl.id] : form.plans.filter((x) => x !== pl.id) })}
                    />
                    {pl.name}
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t("validFrom")} htmlFor={`cp-${p}-from`} error={err("validFrom")} optional={tc("optional")}>
                <Input id={`cp-${p}-from`} type="date" dir="ltr" value={form.validFrom} onChange={(e) => setForm({ ...form, validFrom: e.target.value })} {...a11y("validFrom")} />
              </Field>
              <Field label={t("validUntil")} htmlFor={`cp-${p}-until`} error={err("validUntil")} optional={tc("optional")}>
                <Input id={`cp-${p}-until`} type="date" dir="ltr" value={form.validUntil} onChange={(e) => setForm({ ...form, validUntil: e.target.value })} {...a11y("validUntil")} />
              </Field>
            </div>
            <Field label={t("maxRedemptions")} htmlFor={`cp-${p}-max`} error={err("maxRedemptions")} optional={tc("optional")}>
              <Input id={`cp-${p}-max`} inputMode="numeric" dir="ltr" className="num max-w-40" value={form.maxRedemptions} onChange={(e) => setForm({ ...form, maxRedemptions: e.target.value })} {...a11y("maxRedemptions")} />
            </Field>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <Checkbox checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />
              {t("active")}
            </label>
            <Button type="submit" loading={pending}>
              {tc("save")}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function CouponRowActions({ id, code, active, deletable }: { id: string; code: string; active: boolean; deletable: boolean }) {
  const t = useTranslations("admin.coupons");
  const tc = useTranslations("common");
  const errors = useAdminErrors();
  const router = useRouter();
  const [confirm, setConfirm] = useState(false);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean } & Record<string, unknown>>, done: string) =>
    start(async () => {
      try {
        const res = (await fn()) as Parameters<typeof errors.failure>[0] | { ok: true };
        if (!res.ok) {
          toast.error(errors.failure(res));
          return;
        }
        toast.success(done);
        setConfirm(false);
        router.refresh();
      } catch {
        toast.error(errors.network());
      }
    });
  return (
    <div className="flex items-center gap-1">
      <Button size="sm" variant="outline" className="min-h-11 sm:min-h-9" loading={pending && !confirm} onClick={() => run(() => couponActiveAction(id, !active), active ? t("deactivated") : t("activated"))}>
        {active ? t("deactivate") : t("activate")}
      </Button>
      {deletable ? (
        <>
          <Button size="icon" variant="ghost" aria-label={t("deleteCode", { code })} onClick={() => setConfirm(true)}>
            <Trash2 />
          </Button>
          <ConfirmDialog
            open={confirm}
            onOpenChange={setConfirm}
            title={t("deleteTitle", { code })}
            description={t("deleteBody")}
            confirmLabel={tc("delete")}
            cancelLabel={tc("cancel")}
            destructive
            loading={pending}
            onConfirm={() => run(() => deleteCouponAction(id), t("deleted"))}
          />
        </>
      ) : null}
    </div>
  );
}
