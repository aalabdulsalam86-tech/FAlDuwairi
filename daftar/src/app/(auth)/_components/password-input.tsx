"use client";

import { useState } from "react";
import { Check, Eye, EyeOff, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { passwordStrength } from "@/lib/validation/auth";
import { cn } from "@/lib/utils";

/** Password field with a visible show/hide toggle (44px target, announced state). */
export function PasswordInput({ id, className, ...props }: React.InputHTMLAttributes<HTMLInputElement> & { id: string }) {
  const t = useTranslations("auth.password");
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <Input
        id={id}
        type={visible ? "text" : "password"}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        className={cn("pe-12", className)}
        {...props}
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? t("hide") : t("show")}
        aria-pressed={visible}
        aria-controls={id}
        className="absolute inset-y-0 end-0 flex w-11 items-center justify-center rounded-md text-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring [&_svg]:size-[18px]"
      >
        {visible ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
      </button>
    </div>
  );
}

const TONES = ["bg-border-strong", "bg-danger", "bg-warning", "bg-info", "bg-success"] as const;

/** Live strength hint under a new-password field. Fixed height, so the form does not jump while typing. */
export function PasswordStrengthMeter({ password, id }: { password: string; id?: string }) {
  const t = useTranslations("auth.strength");
  const s = passwordStrength(password);
  const levels = ["empty", "weak", "fair", "good", "strong"] as const;
  const rules = [
    { ok: s.checks.length, label: t("ruleLength") },
    { ok: s.checks.letters, label: t("ruleLetters") },
    { ok: s.checks.digits, label: t("ruleDigits") },
  ];
  return (
    <div id={id} className="flex flex-col gap-2" aria-live="polite">
      <div className="flex items-center gap-2">
        <div className="flex flex-1 gap-1" aria-hidden>
          {[1, 2, 3, 4].map((i) => (
            <span key={i} className={cn("h-1.5 flex-1 rounded-full transition-colors", s.score >= i ? TONES[s.score] : "bg-surface-2")} />
          ))}
        </div>
        <span className="min-w-16 text-end text-xs text-muted">{password ? t(levels[s.score]) : t("label")}</span>
      </div>
      <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
        {rules.map((r) => (
          <li key={r.label} className={cn("inline-flex items-center gap-1", r.ok ? "text-success" : "text-muted")}>
            {r.ok ? <Check className="size-3.5" aria-hidden /> : <X className="size-3.5" aria-hidden />}
            <span>{r.label}</span>
            <span className="sr-only">{r.ok ? t("met") : t("notMet")}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
