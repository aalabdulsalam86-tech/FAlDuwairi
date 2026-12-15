"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Monitor, Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, NativeSelect } from "@/components/ui/input";
import { profileSchema, THEMES } from "@/lib/validation/settings";
import { updateProfileAction } from "../actions";
import { useFlowForm } from "./use-flow-form";

type Theme = (typeof THEMES)[number];

/** Same storage key and class as the shell's theme toggle, so both stay in sync. */
function applyTheme(theme: Theme) {
  try {
    localStorage.setItem("daftar-theme", theme);
  } catch {
    // Storage unavailable: the choice still applies to this page.
  }
  const dark = theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
}

const THEME_ICONS = { light: Sun, dark: Moon, system: Monitor } as const;

export function ProfileForm({ initial, email }: { initial: { fullName: string; locale: "ar" | "en"; theme: Theme }; email: string }) {
  const t = useTranslations("settings.profile");
  const tcommon = useTranslations("common");
  const router = useRouter();
  const f = useFlowForm("prof");
  const [values, setValues] = useState(initial);
  const dirty = JSON.stringify(values) !== JSON.stringify(initial);

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!f.check(profileSchema, values)) return;
    f.run(
      () => updateProfileAction(values),
      (data) => {
        applyTheme(data.theme as Theme);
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
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field label={t("fullName")} htmlFor={f.id("fullName")} error={f.err("fullName")}>
            <Input
              id={f.id("fullName")}
              value={values.fullName}
              onChange={(e) => {
                setValues((v) => ({ ...v, fullName: e.target.value }));
                f.clear("fullName");
              }}
              autoComplete="name"
              maxLength={120}
              required
              aria-invalid={Boolean(f.errors.fullName)}
              aria-describedby={f.describedBy("fullName")}
            />
          </Field>
          <Field label={t("email")} htmlFor={f.id("email")} hint={t("emailHint")}>
            <Input id={f.id("email")} value={email} readOnly dir="ltr" className="bg-surface-2 text-start" aria-describedby={`${f.id("email")}-desc`} />
          </Field>
          <Field label={t("language")} htmlFor={f.id("locale")}>
            <NativeSelect
              id={f.id("locale")}
              value={values.locale}
              onChange={(e) => setValues((v) => ({ ...v, locale: e.target.value as "ar" | "en" }))}
            >
              <option value="ar" lang="ar">
                {tcommon("arabic")}
              </option>
              <option value="en" lang="en">
                {tcommon("english")}
              </option>
            </NativeSelect>
          </Field>
          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1.5 text-sm font-medium">{t("theme")}</legend>
            <div className="grid grid-cols-3 gap-2">
              {THEMES.map((th) => {
                const Icon = THEME_ICONS[th];
                return (
                  <label
                    key={th}
                    className="flex min-h-11 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-border p-2 text-center text-xs font-medium transition-colors hover:bg-surface-2 has-[:checked]:border-primary has-[:checked]:bg-primary-soft has-[:checked]:text-primary-soft-foreground has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring"
                  >
                    <input
                      type="radio"
                      name="theme"
                      value={th}
                      className="sr-only"
                      checked={values.theme === th}
                      onChange={() => setValues((v) => ({ ...v, theme: th }))}
                    />
                    <Icon className="size-4" aria-hidden />
                    {t(`themes.${th}`)}
                  </label>
                );
              })}
            </div>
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
