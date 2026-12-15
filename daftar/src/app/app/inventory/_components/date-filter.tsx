"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import { useTranslations } from "next-intl";
import { Input, Label } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** From/to date inputs bound to ?from= and ?to= (yyyy-MM-dd, business days). */
export function DateFilter({ className }: { className?: string }) {
  const tc = useTranslations("common");
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [pending, start] = useTransition();

  const set = (param: "from" | "to", value: string) => {
    const next = new URLSearchParams(sp.toString());
    if (value) next.set(param, value);
    else next.delete(param);
    next.delete("page");
    start(() => router.replace(`${pathname}?${next.toString()}`));
  };

  return (
    <div className={cn("flex items-center gap-2", pending && "opacity-70", className)}>
      {(["from", "to"] as const).map((p) => (
        <div key={p} className="flex items-center gap-1.5">
          <Label htmlFor={`movements-${p}`} className="text-xs text-muted">
            {tc(p)}
          </Label>
          <Input
            id={`movements-${p}`}
            type="date"
            dir="ltr"
            className="num h-10 w-40 text-sm"
            value={sp.get(p) ?? ""}
            onChange={(e) => set(p, e.target.value)}
          />
        </div>
      ))}
    </div>
  );
}
