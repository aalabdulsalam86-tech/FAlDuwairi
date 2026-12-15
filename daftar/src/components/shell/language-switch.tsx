"use client";

import { useTransition } from "react";
import { Languages } from "lucide-react";
import { useLocale } from "next-intl";
import { setLocaleAction } from "@/app/actions/locale";
import { Button } from "@/components/ui/button";

/** Switches between Arabic and English (the label is always in the other language). */
export function LanguageSwitch({ compact = false }: { compact?: boolean }) {
  const locale = useLocale();
  const [pending, start] = useTransition();
  const next = locale === "ar" ? "en" : "ar";
  return (
    <Button
      variant="ghost"
      size={compact ? "icon" : "sm"}
      lang={next}
      aria-label={next === "en" ? "Switch to English" : "التبديل إلى العربية"}
      disabled={pending}
      onClick={() => start(() => setLocaleAction(next))}
    >
      <Languages />
      {compact ? null : <span>{next === "en" ? "English" : "العربية"}</span>}
    </Button>
  );
}
