import { cn } from "@/lib/utils";
import { money } from "@/lib/format";

/** Money in Latin tabular digits. `estimated` marks profit computed with missing costs. */
export function Money({
  minor,
  currency,
  locale,
  className,
  signed,
  symbol = true,
  tone,
}: {
  minor: number | null | undefined;
  currency: string;
  locale: string;
  className?: string;
  signed?: boolean;
  symbol?: boolean;
  tone?: "auto";
}) {
  const color =
    tone === "auto" && typeof minor === "number" ? (minor < 0 ? "text-danger-text" : minor > 0 ? "text-success" : "") : "";
  return <span className={cn("num whitespace-nowrap", color, className)}>{money(minor, currency, locale, { signed, symbol })}</span>;
}
