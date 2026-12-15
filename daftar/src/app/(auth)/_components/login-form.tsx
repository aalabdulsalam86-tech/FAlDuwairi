"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { loginSchema } from "@/lib/validation/auth";
import { loginAction } from "../actions";
import { focusFirstError, issuesToFieldErrors, useFlowText } from "./flow-text";
import { Notice } from "./notice";
import { PasswordInput } from "./password-input";

export function LoginForm({ next }: { next: string }) {
  const t = useTranslations("auth");
  const { error: errorText, field } = useFlowText();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [email, setEmail] = useState("");

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const raw = { email: String(fd.get("email") ?? ""), password: String(fd.get("password") ?? ""), next };
    setFormError(null);
    const check = loginSchema.safeParse(raw);
    if (!check.success) {
      const fe = issuesToFieldErrors(check.error.issues);
      setErrors(fe);
      focusFirstError(fe, (k) => `login-${k}`);
      return;
    }
    setErrors({});
    start(async () => {
      const res = await loginAction(raw);
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {});
        setFormError(res.error);
        return;
      }
      router.replace(res.data.redirectTo);
      router.refresh();
    });
  };

  const err = (k: string) => field(errors[k]);

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {formError ? (
        <Notice
          tone="danger"
          action={
            formError === "email_not_confirmed" ? (
              <Link href={`/verify-email?email=${encodeURIComponent(email)}`} className="font-semibold underline underline-offset-4">
                {t("login.resendLink")}
              </Link>
            ) : null
          }
        >
          {errorText(formError)}
        </Notice>
      ) : null}
      <Field label={t("login.email")} htmlFor="login-email" error={err("email")}>
        <Input
          id="login-email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="username"
          dir="ltr"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-invalid={Boolean(errors.email)}
          aria-describedby={errors.email ? "login-email-desc" : undefined}
        />
      </Field>
      <Field label={t("login.password")} htmlFor="login-password" error={err("password")}>
        <PasswordInput
          id="login-password"
          name="password"
          autoComplete="current-password"
          required
          aria-invalid={Boolean(errors.password)}
          aria-describedby={errors.password ? "login-password-desc" : undefined}
        />
      </Field>
      <div className="-mt-2 flex justify-end">
        <Link href="/forgot-password" className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline-offset-4 hover:underline">
          {t("login.forgot")}
        </Link>
      </div>
      <Button type="submit" size="lg" loading={pending} className="w-full">
        {t("login.submit")}
      </Button>
    </form>
  );
}
