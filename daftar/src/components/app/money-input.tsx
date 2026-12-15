"use client";

import * as React from "react";
import { Input } from "@/components/ui/input";
import { currencyInfo } from "@/lib/money";
import { cn } from "@/lib/utils";

/**
 * Amount input: decimal keyboard on phones, Latin digits, currency suffix. The value stays a string;
 * parsing to minor units happens in the shared Zod schema (parseMoney), never with floats.
 */
export function MoneyInput({
  currency,
  locale,
  className,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & { currency: string; locale: string }) {
  const info = currencyInfo(currency);
  return (
    <div className={cn("relative", className)}>
      <Input
        inputMode="decimal"
        autoComplete="off"
        dir="ltr"
        placeholder={info.decimals === 3 ? "0.000" : "0.00"}
        className="num pe-12 text-end rtl:pe-3 rtl:ps-12 rtl:text-start"
        {...props}
      />
      <span className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-sm text-muted rtl:end-auto rtl:start-3">
        {locale === "ar" ? info.symbolAr : info.symbolEn}
      </span>
    </div>
  );
}
