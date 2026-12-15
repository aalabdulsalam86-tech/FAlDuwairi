"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { normalizeDigits } from "@/lib/money";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { signOutAction } from "@/app/actions/session";
import { verifyMfaAction } from "../actions";
import { useFlowText } from "./flow-text";
import { Notice } from "./notice";

export function MfaForm({ next }: { next: string }) {
  const t = useTranslations("auth.mfa");
  const { error: errorText, field } = useFlowText();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [signingOut, startSignOut] = useTransition();
  const [code, setCode] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const focusInput = () => document.getElementById("mfa-code")?.focus();

  const submit = (value: string) => {
    if (pending) return;
    if (!/^\d{6}$/.test(value)) {
      setFieldError("mfaCode");
      focusInput();
      return;
    }
    setFieldError(null);
    setFormError(null);
    start(async () => {
      const res = await verifyMfaAction({ code: value }, next);
      if (!res.ok) {
        setFieldError(res.fieldErrors?.code ?? null);
        if (!res.fieldErrors?.code) setFormError(res.error);
        setCode("");
        focusInput();
        return;
      }
      router.replace(res.data.redirectTo);
      router.refresh();
    });
  };

  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit(code);
      }}
    >
      {formError ? <Notice tone="danger">{errorText(formError)}</Notice> : null}
      <Field label={t("code")} htmlFor="mfa-code" error={field(fieldError)} hint={t("codeHint")}>
        <Input
          id="mfa-code"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]*"
          maxLength={6}
          autoFocus
          dir="ltr"
          className="num h-12 text-center text-xl tracking-[0.5em]"
          value={code}
          aria-invalid={Boolean(fieldError)}
          aria-describedby="mfa-code-desc"
          onChange={(e) => {
            const digits = normalizeDigits(e.target.value).replace(/\D/g, "").slice(0, 6);
            setCode(digits);
            if (digits.length === 6) submit(digits);
          }}
        />
      </Field>
      <Button type="submit" size="lg" loading={pending} className="w-full">
        {t("submit")}
      </Button>
      <Button type="button" variant="ghost" className="w-full" loading={signingOut} onClick={() => startSignOut(() => signOutAction("local"))}>
        {t("otherAccount")}
      </Button>
      <p className="text-xs leading-relaxed text-muted">{t("help")}</p>
    </form>
  );
}
