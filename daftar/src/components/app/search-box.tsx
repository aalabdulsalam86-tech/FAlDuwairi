"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Search, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** Search input bound to the ?q= URL parameter (debounced). */
export function SearchBox({ placeholder, className, param = "q" }: { placeholder?: string; className?: string; param?: string }) {
  const t = useTranslations("common");
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [value, setValue] = useState(sp.get(param) ?? "");
  const [, start] = useTransition();

  useEffect(() => {
    const current = sp.get(param) ?? "";
    if (value === current) return;
    const id = setTimeout(() => {
      const next = new URLSearchParams(sp.toString());
      if (value) next.set(param, value);
      else next.delete(param);
      next.delete("page");
      start(() => router.replace(`${pathname}?${next.toString()}`));
    }, 300);
    return () => clearTimeout(id);
  }, [value, sp, param, pathname, router]);

  return (
    <div className={cn("relative", className)}>
      <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
      <Input
        type="search"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={placeholder ?? t("searchPlaceholder")}
        aria-label={placeholder ?? t("search")}
        className="ps-9 pe-9"
      />
      {value ? (
        <button
          type="button"
          onClick={() => setValue("")}
          aria-label={t("clearFilters")}
          className="absolute end-1 top-1/2 flex size-9 -translate-y-1/2 items-center justify-center rounded-md text-muted hover:bg-surface-2"
        >
          <X className="size-4" />
        </button>
      ) : null}
    </div>
  );
}
