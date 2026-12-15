"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/input";
import { resetPasswordSchema } from "@/lib/validation/auth";
import { resetPasswordAction } from "../actions";
import { focusFirstError, issuesToFieldErrors, useFlowText } from "./flow-text";
import { Notice } from "./notice";
import { PasswordInput, PasswordStrengthMeter } from "./password-input";

export function ResetPasswordForm({ email }: { email: string }) {
  const t = useTranslations("auth.reset");
  const { error: errorText, field } = useFlowText();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        setFormError(null);
        const raw = { password, confirm };
        const check = resetPasswordSchema.safeParse(raw);
        if (!check.success) {
          const fe = issuesToFieldErrors(check.error.issues);
          setErrors(fe);
          focusFirstError(fe, (k) => `reset-${k}`);
          return;
        }
        setErrors({});
        start(async () => {
          const res = await resetPasswordAction(raw);
          if (!res.ok) {
            setErrors(res.fieldErrors ?? {});
            if (res.error !== "validation") setFormError(res.error);
            return;
          }
          toast.success(t("success"));
          router.replace(res.data.redirectTo);
          router.refresh();
        });
      }}
    >
      {formError ? <Notice tone="danger">{errorText(formError)}</Notice> : null}
      {/* Lets password managers attach the new password to the right account. */}
      <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
      <Field label={t("password")} htmlFor="reset-password" error={field(errors.password)}>
        <PasswordInput
          id="reset-password"
          name="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          aria-invalid={Boolean(errors.password)}
          aria-describedby={[errors.password ? "reset-password-desc" : null, "reset-strength"].filter(Boolean).join(" ")}
        />
      </Field>
      <PasswordStrengthMeter id="reset-strength" password={password} />
      <Field label={t("confirm")} htmlFor="reset-confirm" error={field(errors.confirm)}>
        <PasswordInput
          id="reset-confirm"
          name="confirm"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          aria-invalid={Boolean(errors.confirm)}
          aria-describedby={errors.confirm ? "reset-confirm-desc" : undefined}
        />
      </Field>
      <Button type="submit" size="lg" loading={pending} className="w-full">
        {t("submit")}
      </Button>
    </form>
  );
}
