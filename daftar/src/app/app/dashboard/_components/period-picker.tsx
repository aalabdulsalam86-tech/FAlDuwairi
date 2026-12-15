"use client";

import { useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CalendarRange } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label, NativeSelect } from "@/components/ui/input";
import { DASHBOARD_PERIODS, type DashboardPeriod } from "@/lib/insights";
import { cn } from "@/lib/utils";

export interface PeriodPickerLabels {
  period: string;
  from: string;
  to: string;
  apply: string;
  presets: Record<DashboardPeriod, string>;
}

/**
 * Period filter bound to ?period=&from=&to= (business-time-zone dates). One control above everything it scopes;
 * other query parameters (e.g. report grouping) are kept.
 */
export function PeriodPicker({
  value,
  from,
  to,
  labels,
  className,
}: {
  value: DashboardPeriod;
  from: string;
  to: string;
  labels: PeriodPickerLabels;
  className?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [pending, start] = useTransition();
  const [preset, setPreset] = useState<DashboardPeriod>(value);
  const [customFrom, setCustomFrom] = useState(from);
  const [customTo, setCustomTo] = useState(to);

  const navigate = (next: DashboardPeriod, range?: { from: string; to: string }) => {
    const params = new URLSearchParams(sp.toString());
    params.delete("page");
    params.set("period", next);
    if (next === "custom" && range) {
      params.set("from", range.from);
      params.set("to", range.to);
    } else {
      params.delete("from");
      params.delete("to");
    }
    start(() => router.replace(`${pathname}?${params.toString()}`, { scroll: false }));
  };

  return (
    <div className={cn("flex flex-wrap items-end gap-2", pending && "opacity-70", className)} aria-busy={pending || undefined}>
      <div className="flex flex-col gap-1">
        <Label htmlFor="period-preset" className="sr-only">
          {labels.period}
        </Label>
        <div className="relative">
          <CalendarRange className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <NativeSelect
            id="period-preset"
            value={preset}
            className="min-w-44 ps-9"
            onChange={(e) => {
              const next = e.target.value as DashboardPeriod;
              setPreset(next);
              if (next !== "custom") navigate(next);
            }}
          >
            {DASHBOARD_PERIODS.map((p) => (
              <option key={p} value={p}>
                {labels.presets[p]}
              </option>
            ))}
          </NativeSelect>
        </div>
      </div>
      {preset === "custom" ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (customFrom && customTo) navigate("custom", { from: customFrom, to: customTo });
          }}
        >
          <div className="flex flex-col gap-1">
            <Label htmlFor="period-from" className="text-xs text-muted">
              {labels.from}
            </Label>
            <Input id="period-from" type="date" required value={customFrom} max={customTo || undefined} onChange={(e) => setCustomFrom(e.target.value)} className="num w-40" />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="period-to" className="text-xs text-muted">
              {labels.to}
            </Label>
            <Input id="period-to" type="date" required value={customTo} min={customFrom || undefined} onChange={(e) => setCustomTo(e.target.value)} className="num w-40" />
          </div>
          <Button type="submit" variant="outline" loading={pending}>
            {labels.apply}
          </Button>
        </form>
      ) : null}
    </div>
  );
}
