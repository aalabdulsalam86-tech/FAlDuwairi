import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Signed stock change, e.g. +12 (in) or -3 (out). Latin digits, always left-to-right. */
export function MovementDelta({ delta, locale, className }: { delta: number; locale: string; className?: string }) {
  return (
    <span dir="ltr" className={cn("num shrink-0 font-semibold", delta > 0 ? "text-success" : "text-danger-text", className)}>
      {delta > 0 ? "+" : "-"}
      {formatNumber(Math.abs(delta), locale)}
    </span>
  );
}
