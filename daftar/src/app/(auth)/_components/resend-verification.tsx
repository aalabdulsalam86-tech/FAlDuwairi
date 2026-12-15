"use client";

import { useEffect, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { emailOnlySchema } from "@/lib/validation/auth";
import { resendVerificationAction } from "../actions";
import { issuesToFieldErrors, useFlowText } from "./flow-text";

const COOLDOWN_SECONDS = 60;

/** Resend button with a visible cooldown (the server also rate-limits by IP and address). */
export function ResendVerification({ initialEmail }: { initialEmail: string | null }) {
  const t = useTranslations("auth.verify");
  const { error: errorText, field } = useFlowText();
  const [pending, start] = useTransition();
  const [email, setEmail] = useState(initialEmail ?? "");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(id);
  }, [cooldown]);

  const resend = () => {
    const check = emailOnlySchema.safeParse({ email });
    if (!check.success) {
      setFieldError(issuesToFieldErrors(check.error.issues).email ?? "invalidEmail");
      document.getElementById("resend-email")?.focus();
      return;
    }
    setFieldError(null);
    start(async () => {
      const res = await resendVerificationAction({ email });
      if (!res.ok) {
        toast.error(errorText(res.error));
        if (res.error === "rate_limited") setCooldown(COOLDOWN_SECONDS);
        return;
      }
      toast.success(t("resent"));
      setCooldown(COOLDOWN_SECONDS);
    });
  };

  return (
    <div className="flex flex-col gap-3">
      {initialEmail ? null : (
        <Field label={t("email")} htmlFor="resend-email" error={field(fieldError)}>
          <Input
            id="resend-email"
            type="email"
            inputMode="email"
            autoComplete="email"
            dir="ltr"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={Boolean(fieldError)}
            aria-describedby={fieldError ? "resend-email-desc" : undefined}
          />
        </Field>
      )}
      <Button type="button" variant="outline" size="lg" className="w-full" loading={pending} disabled={cooldown > 0} onClick={resend}>
        <span className="num">{cooldown > 0 ? t("resendIn", { seconds: cooldown }) : t("resend")}</span>
      </Button>
    </div>
  );
}
