import Link from "next/link";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/**
 * A stat tile: label, value, change vs the previous period (signed %, coloured by whether up is good, always
 * with an arrow icon and words, never colour alone) and an optional note.
 */
export function MetricCard({
  label,
  value,
  change,
  changeText,
  previousText,
  upIsGood = true,
  estimatedLabel,
  note,
  href,
}: {
  label: string;
  value: React.ReactNode;
  /** null = no comparison possible (previous was zero). undefined = no comparison for this card. */
  change?: number | null;
  /** e.g. "+12.5% vs previous period", or "No data to compare". */
  changeText?: string;
  previousText?: string;
  upIsGood?: boolean;
  estimatedLabel?: string | null;
  note?: React.ReactNode;
  href?: string;
}) {
  const direction = change === null || change === undefined || change === 0 ? "flat" : change > 0 ? "up" : "down";
  const good = direction === "flat" ? null : (direction === "up") === upIsGood;
  const Icon = direction === "up" ? ArrowUpRight : direction === "down" ? ArrowDownRight : Minus;
  const body = (
    <>
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm text-muted">{label}</p>
        {estimatedLabel ? <Badge tone="warning">{estimatedLabel}</Badge> : null}
      </div>
      <p className="mt-1 text-2xl font-bold tracking-tight [font-variant-numeric:normal]">{value}</p>
      {changeText !== undefined ? (
        <p
          className={cn(
            "mt-1 flex items-center gap-1 text-xs",
            good === null ? "text-muted" : good ? "text-success" : "text-danger-text",
          )}
        >
          <Icon className="size-3.5 shrink-0 rtl:-scale-x-100" aria-hidden />
          <span>{changeText}</span>
        </p>
      ) : null}
      {previousText ? <p className="mt-0.5 text-xs text-muted">{previousText}</p> : null}
      {note ? <div className="mt-1 text-xs text-muted">{note}</div> : null}
    </>
  );
  return (
    <Card className="p-4">
      {href ? (
        <Link href={href} className="-m-1 block rounded-md p-1 hover:bg-surface-2/60">
          {body}
        </Link>
      ) : (
        body
      )}
    </Card>
  );
}
