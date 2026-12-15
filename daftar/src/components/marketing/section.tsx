import * as React from "react";
import { cn } from "@/lib/utils";

/** Page-width container used by every marketing section. */
export function Container({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("mx-auto w-full max-w-6xl px-4 sm:px-6", className)} {...props} />;
}

export function Section({
  id,
  labelledBy,
  tone = "plain",
  className,
  children,
}: {
  id?: string;
  labelledBy: string;
  tone?: "plain" | "surface";
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={labelledBy}
      className={cn("scroll-mt-20 py-16 sm:py-24", tone === "surface" && "border-y border-border bg-surface", className)}
    >
      <Container>{children}</Container>
    </section>
  );
}

export function SectionHeading({
  id,
  eyebrow,
  title,
  subtitle,
  align = "center",
  as: Heading = "h2",
  className,
}: {
  id: string;
  eyebrow?: React.ReactNode;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  align?: "center" | "start";
  as?: "h1" | "h2";
  className?: string;
}) {
  return (
    <div className={cn("max-w-2xl", align === "center" ? "mx-auto text-center" : "text-start", className)}>
      {eyebrow ? <p className="text-sm font-semibold text-primary">{eyebrow}</p> : null}
      <Heading
        id={id}
        className={cn(
          "mt-2 text-balance font-bold leading-tight text-foreground",
          Heading === "h1" ? "text-3xl sm:text-4xl lg:text-5xl" : "text-2xl sm:text-3xl lg:text-4xl",
        )}
      >
        {title}
      </Heading>
      {subtitle ? <p className="mt-4 text-pretty text-base text-muted sm:text-lg">{subtitle}</p> : null}
    </div>
  );
}

/** Small check-list used by feature cards, plan cards and the demo panels. */
export function CheckList({ items, className, iconClassName }: { items: readonly string[]; className?: string; iconClassName?: string }) {
  return (
    <ul className={cn("space-y-2", className)}>
      {items.map((item) => (
        <li key={item} className="flex items-start gap-2 text-sm">
          <svg viewBox="0 0 20 20" aria-hidden className={cn("mt-0.5 size-4 shrink-0 text-primary", iconClassName)} fill="none">
            <circle cx="10" cy="10" r="9" className="fill-primary-soft" />
            <path d="m6 10.2 2.6 2.6L14 7.4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}
