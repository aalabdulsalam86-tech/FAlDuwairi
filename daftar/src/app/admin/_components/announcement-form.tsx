"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { announcementActiveAction, createAnnouncementAction } from "../actions";
import { useAdminErrors } from "./use-admin-errors";

const EMPTY = { titleAr: "", titleEn: "", bodyAr: "", bodyEn: "", level: "info", startsOn: "", endsOn: "", publish: true };

export function AnnouncementForm() {
  const t = useTranslations("admin.announcements");
  const errors = useAdminErrors();
  const router = useRouter();
  const [form, setForm] = useState(EMPTY);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setForm({ ...form, [k]: e.target.value });
  const err = (k: string) => errors.field(fieldErrors[k]);
  const a11y = (k: string) => ({ "aria-invalid": fieldErrors[k] ? true : undefined, "aria-describedby": fieldErrors[k] ? `ann-${k}-desc` : undefined });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      setFieldErrors({});
      try {
        const res = await createAnnouncementAction(form);
        if (!res.ok) {
          if (res.fieldErrors) setFieldErrors(res.fieldErrors);
          toast.error(errors.failure(res));
          return;
        }
        toast.success(t("created"));
        setForm(EMPTY);
        router.refresh();
      } catch {
        toast.error(errors.network());
      }
    });
  };

  return (
    <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2" noValidate>
      <Field label={t("titleAr")} htmlFor="ann-titleAr" error={err("titleAr")}>
        <Input id="ann-titleAr" lang="ar" dir="rtl" value={form.titleAr} onChange={set("titleAr")} maxLength={120} {...a11y("titleAr")} />
      </Field>
      <Field label={t("titleEn")} htmlFor="ann-titleEn" error={err("titleEn")}>
        <Input id="ann-titleEn" lang="en" dir="ltr" value={form.titleEn} onChange={set("titleEn")} maxLength={120} {...a11y("titleEn")} />
      </Field>
      <Field label={t("bodyAr")} htmlFor="ann-bodyAr" error={err("bodyAr")}>
        <Textarea id="ann-bodyAr" lang="ar" dir="rtl" rows={3} value={form.bodyAr} onChange={set("bodyAr")} maxLength={600} {...a11y("bodyAr")} />
      </Field>
      <Field label={t("bodyEn")} htmlFor="ann-bodyEn" error={err("bodyEn")}>
        <Textarea id="ann-bodyEn" lang="en" dir="ltr" rows={3} value={form.bodyEn} onChange={set("bodyEn")} maxLength={600} {...a11y("bodyEn")} />
      </Field>
      <Field label={t("level")} htmlFor="ann-level">
        <NativeSelect id="ann-level" value={form.level} onChange={set("level")}>
          {(["info", "warning", "critical"] as const).map((l) => (
            <option key={l} value={l}>
              {t(`levels.${l}`)}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t("startsOn")} htmlFor="ann-startsOn" error={err("startsOn")} optional={t("optional")}>
          <Input id="ann-startsOn" type="date" dir="ltr" value={form.startsOn} onChange={set("startsOn")} {...a11y("startsOn")} />
        </Field>
        <Field label={t("endsOn")} htmlFor="ann-endsOn" error={err("endsOn")} optional={t("optional")}>
          <Input id="ann-endsOn" type="date" dir="ltr" value={form.endsOn} onChange={set("endsOn")} {...a11y("endsOn")} />
        </Field>
      </div>
      <label className="flex min-h-11 items-center gap-2 text-sm sm:col-span-2">
        <Checkbox checked={form.publish} onChange={(e) => setForm({ ...form, publish: e.target.checked })} />
        {t("publishNow")}
      </label>
      <Button type="submit" loading={pending} className="justify-self-start sm:col-span-2">
        {t("create")}
      </Button>
    </form>
  );
}

export function AnnouncementToggle({ id, active }: { id: string; active: boolean }) {
  const t = useTranslations("admin.announcements");
  const errors = useAdminErrors();
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      variant={active ? "outline" : "primary"}
      loading={pending}
      className="min-h-11 sm:min-h-9"
      onClick={() =>
        start(async () => {
          try {
            const res = await announcementActiveAction(id, !active);
            if (!res.ok) {
              toast.error(errors.failure(res));
              return;
            }
            toast.success(active ? t("unpublished") : t("published"));
            router.refresh();
          } catch {
            toast.error(errors.network());
          }
        })
      }
    >
      {active ? t("unpublish") : t("publish")}
    </Button>
  );
}
