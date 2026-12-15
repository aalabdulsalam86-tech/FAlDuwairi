"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** Two native date inputs bound to ?from= and ?to= (yyyy-MM-dd). Used with period=custom. */
export function DateRangeInputs({ fromLabel, toLabel, className }: { fromLabel: string; toLabel: string; className?: string }) {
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
    <div className={cn("flex flex-wrap items-center gap-2", pending && "opacity-70", className)}>
      {(["from", "to"] as const).map((param) => (
        <label key={param} className="flex items-center gap-1.5 text-sm text-muted">
          {param === "from" ? fromLabel : toLabel}
          <Input
            type="date"
            dir="ltr"
            className="num h-10 w-40 text-sm"
            defaultValue={sp.get(param) ?? ""}
            onChange={(e) => set(param, e.target.value)}
          />
        </label>
      ))}
    </div>
  );
}
