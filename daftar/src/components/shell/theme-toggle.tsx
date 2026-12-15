"use client";

import { useEffect, useState } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

type Theme = "light" | "dark" | "system";

function apply(theme: Theme) {
  const dark = theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
}

export function ThemeToggle({ className }: { className?: string }) {
  const t = useTranslations("common");
  const [theme, setTheme] = useState<Theme>("system");

  useEffect(() => {
    const saved = (localStorage.getItem("daftar-theme") as Theme | null) ?? "system";
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reading a browser-only value after mount
    setTheme(saved);
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => apply((localStorage.getItem("daftar-theme") as Theme | null) ?? "system");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const options: { value: Theme; label: string; icon: React.ReactNode }[] = [
    { value: "light", label: t("themeLight"), icon: <Sun /> },
    { value: "dark", label: t("themeDark"), icon: <Moon /> },
    { value: "system", label: t("themeSystem"), icon: <Monitor /> },
  ];

  return (
    <div role="radiogroup" aria-label={t("theme")} className={cn("inline-flex rounded-lg bg-surface-2 p-1", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={theme === o.value}
          aria-label={o.label}
          title={o.label}
          onClick={() => {
            localStorage.setItem("daftar-theme", o.value);
            setTheme(o.value);
            apply(o.value);
          }}
          className={cn(
            "flex size-9 items-center justify-center rounded-md text-muted [&_svg]:size-4",
            theme === o.value && "bg-surface text-foreground shadow-sm",
          )}
        >
          {o.icon}
        </button>
      ))}
    </div>
  );
}
