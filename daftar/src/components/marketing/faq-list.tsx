import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import type { QA } from "./content";

/**
 * Accessible accordion built on native <details>/<summary>: keyboard and screen reader support
 * come from the browser and it works without JavaScript.
 */
export function FaqList({ items, headingLevel = "h3", className }: { items: readonly QA[]; headingLevel?: "h3" | "h4"; className?: string }) {
  const Heading = headingLevel;
  return (
    <div className={cn("divide-y divide-border rounded-xl border border-border bg-surface", className)}>
      {items.map((item) => (
        <details key={item.q} className="group px-4 sm:px-5">
          <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 rounded-md py-3 [&::-webkit-details-marker]:hidden">
            <Heading className="text-[15px] font-semibold leading-snug text-foreground sm:text-base">{item.q}</Heading>
            <ChevronDown aria-hidden className="size-5 shrink-0 text-muted transition-transform group-open:rotate-180" />
          </summary>
          <p className="pb-4 pe-8 text-pretty text-muted">{item.a}</p>
        </details>
      ))}
    </div>
  );
}
