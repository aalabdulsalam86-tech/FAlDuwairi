"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input } from "@/components/ui/input";
import { registerSchema } from "@/lib/validation/auth";
import { registerAction } from "../actions";
import { focusFirstError, issuesToFieldErrors, useFlowText } from "./flow-text";
import { Notice } from "./notice";
import { PasswordInput, PasswordStrengthMeter } from "./password-input";

export function RegisterForm({ next }: { next: string }) {
  const t = useTranslations("auth.register");
  const { error: errorText, field } = useFlowText();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [password, setPassword] = useState("");

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const raw = {
      fullName: String(fd.get("fullName") ?? ""),
      email: String(fd.get("email") ?? ""),
      password: String(fd.get("password") ?? ""),
      acceptTerms: fd.get("acceptTerms") === "on",
      next,
    };
    setFormError(null);
    const check = registerSchema.safeParse(raw);
    if (!check.success) {
      const fe = issuesToFieldErrors(check.error.issues);
      setErrors(fe);
      focusFirstError(fe, (k) => `register-${k}`);
      return;
    }
    setErrors({});
    start(async () => {
      const res = await registerAction(raw);
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        if (!res.fieldErrors || res.error !== "validation") setFormError(res.error);
        focusFirstError(res.fieldErrors ?? {}, (k) => `register-${k}`);
        return;
      }
      router.push(res.data.redirectTo);
    });
  };

  const err = (k: string) => field(errors[k]);
  const describedBy = (k: string, extra?: string) => [errors[k] ? `register-${k}-desc` : null, extra].filter(Boolean).join(" ") || undefined;

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {formError ? <Notice tone="danger">{errorText(formError)}</Notice> : null}
      <Field label={t("fullName")} htmlFor="register-fullName" error={err("fullName")}>
        <Input
          id="register-fullName"
          name="fullName"
          autoComplete="name"
          maxLength={120}
          required
          aria-invalid={Boolean(errors.fullName)}
          aria-describedby={describedBy("fullName")}
        />
      </Field>
      <Field label={t("email")} htmlFor="register-email" error={err("email")}>
        <Input
          id="register-email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          dir="ltr"
          required
          aria-invalid={Boolean(errors.email)}
          aria-describedby={describedBy("email")}
        />
      </Field>
      <Field label={t("password")} htmlFor="register-password" error={err("password")}>
        <PasswordInput
          id="register-password"
          name="password"
          autoComplete="new-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          aria-invalid={Boolean(errors.password)}
          aria-describedby={describedBy("password", "register-password-strength")}
        />
      </Field>
      <PasswordStrengthMeter id="register-password-strength" password={password} />
      <div className="flex flex-col gap-1.5">
        <div className="flex items-start gap-3">
          <Checkbox
            id="register-acceptTerms"
            name="acceptTerms"
            className="mt-0.5 size-6 shrink-0"
            required
            aria-invalid={Boolean(errors.acceptTerms)}
            aria-describedby={errors.acceptTerms ? "register-acceptTerms-desc" : undefined}
          />
          <label htmlFor="register-acceptTerms" className="text-sm leading-relaxed">
            {t.rich("acceptTerms", {
              terms: (chunks) => (
                <Link href="/terms" target="_blank" rel="noopener" className="font-medium text-primary underline underline-offset-4">
                  {chunks}
                </Link>
              ),
              privacy: (chunks) => (
                <Link href="/privacy" target="_blank" rel="noopener" className="font-medium text-primary underline underline-offset-4">
                  {chunks}
                </Link>
              ),
            })}
          </label>
        </div>
        {errors.acceptTerms ? (
          <p id="register-acceptTerms-desc" role="alert" className="text-sm text-danger-text">
            {err("acceptTerms")}
          </p>
        ) : null}
      </div>
      <Button type="submit" size="lg" loading={pending} className="w-full">
        {t("submit")}
      </Button>
    </form>
  );
}
