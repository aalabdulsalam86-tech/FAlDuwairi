"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** A native date input bound to ?date= (yyyy-MM-dd). */
export function DatePicker({ value, label, className }: { value: string; label: string; className?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [pending, start] = useTransition();
  return (
    <Input
      key={value}
      type="date"
      dir="ltr"
      aria-label={label}
      className={cn("num h-11 w-40 text-sm", pending && "opacity-70", className)}
      defaultValue={value}
      onChange={(e) => {
        if (!e.target.value) return;
        const next = new URLSearchParams(sp.toString());
        next.set("date", e.target.value);
        start(() => router.replace(`${pathname}?${next.toString()}`));
      }}
    />
  );
}
