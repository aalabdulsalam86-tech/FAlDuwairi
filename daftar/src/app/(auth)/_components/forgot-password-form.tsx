"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { emailOnlySchema } from "@/lib/validation/auth";
import { forgotPasswordAction } from "../actions";
import { issuesToFieldErrors, useFlowText } from "./flow-text";
import { Notice } from "./notice";

/** Always shows the same confirmation, whether or not the address has an account. */
export function ForgotPasswordForm() {
  const t = useTranslations("auth.forgot");
  const { error: errorText, field } = useFlowText();
  const [pending, start] = useTransition();
  const [email, setEmail] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);

  if (sentTo) {
    return (
      <div className="flex flex-col gap-4">
        <Notice tone="success">
          {t.rich("sent", {
            address: sentTo,
            email: (chunks) => (
              <strong dir="ltr" className="font-semibold">
                {chunks}
              </strong>
            ),
          })}
        </Notice>
        <p className="text-sm text-muted">{t("sentHint")}</p>
        <Button type="button" variant="outline" className="w-full" onClick={() => setSentTo(null)}>
          {t("tryAgain")}
        </Button>
      </div>
    );
  }

  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        setFormError(null);
        const check = emailOnlySchema.safeParse({ email });
        if (!check.success) {
          setFieldError(issuesToFieldErrors(check.error.issues).email ?? "invalidEmail");
          document.getElementById("forgot-email")?.focus();
          return;
        }
        setFieldError(null);
        start(async () => {
          const res = await forgotPasswordAction({ email });
          if (!res.ok) {
            setFieldError(res.fieldErrors?.email ?? null);
            if (!res.fieldErrors?.email) setFormError(res.error);
            return;
          }
          setSentTo(check.data.email);
        });
      }}
    >
      {formError ? <Notice tone="danger">{errorText(formError)}</Notice> : null}
      <Field label={t("email")} htmlFor="forgot-email" error={field(fieldError)}>
        <Input
          id="forgot-email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          dir="ltr"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-invalid={Boolean(fieldError)}
          aria-describedby={fieldError ? "forgot-email-desc" : undefined}
        />
      </Field>
      <Button type="submit" size="lg" loading={pending} className="w-full">
        {t("submit")}
      </Button>
    </form>
  );
}
