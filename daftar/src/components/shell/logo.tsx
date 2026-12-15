import { cn } from "@/lib/utils";

/** Daftar mark: a folded notebook page with the letter د ending in a check. */
export function Logo({ className, mono = false }: { className?: string; mono?: boolean }) {
  if (mono) {
    return (
      <svg viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" className={cn("size-8", className)} aria-hidden>
        <path d="M19 11h19.5L49 21.5V49a4 4 0 0 1-4 4H19a4 4 0 0 1-4-4V15a4 4 0 0 1 4-4Z" />
        <path d="M38.5 11v7.5a3 3 0 0 0 3 3H49" />
        <path d="M27.5 26.5 37.6 39.4c1.2 1.6.2 3.6-1.8 3.6H23.4l-3.6-5.2" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 64 64" className={cn("size-8", className)} aria-hidden>
      <rect width="64" height="64" rx="15" fill="#145C4A" />
      <path d="M19 11h19.5L49 21.5V49a4 4 0 0 1-4 4H19a4 4 0 0 1-4-4V15a4 4 0 0 1 4-4Z" fill="#F7F9F8" />
      <path d="M38.5 11v7.5a3 3 0 0 0 3 3H49Z" fill="#D5A453" />
      <path d="M27.5 26.5 37.6 39.4c1.2 1.6.2 3.6-1.8 3.6H23.4l-3.6-5.2" fill="none" stroke="#145C4A" strokeWidth="4.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Wordmark({ locale, className }: { locale: string; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <Logo className="size-8" />
      <span className="text-lg font-bold tracking-tight">{locale === "ar" ? "دفتر" : "Daftar"}</span>
    </span>
  );
}
