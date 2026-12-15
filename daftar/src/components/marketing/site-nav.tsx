"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { Menu, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button, buttonVariants } from "@/components/ui/button";
import { LanguageSwitch } from "@/components/shell/language-switch";

export interface SiteNavLink {
  href: string;
  label: string;
}

function isCurrent(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Desktop navigation links with aria-current on the page being viewed. */
export function DesktopNav({ links, label }: { links: readonly SiteNavLink[]; label: string }) {
  const pathname = usePathname();
  return (
    <nav aria-label={label} className="hidden lg:block">
      <ul className="flex items-center gap-1">
        {links.map((l) => {
          const current = isCurrent(pathname, l.href);
          return (
            <li key={l.href}>
              <Link
                href={l.href}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "inline-flex h-11 items-center rounded-md px-3 text-[15px] font-medium text-muted transition-colors hover:bg-surface-2 hover:text-foreground",
                  current && "text-foreground",
                )}
              >
                {l.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Mobile menu: a disclosure panel under the header that closes on navigation, Escape or outside click. */
export function MobileNav({
  links,
  label,
  openLabel,
  closeLabel,
  login,
}: {
  links: readonly SiteNavLink[];
  label: string;
  openLabel: string;
  closeLabel: string;
  login: SiteNavLink;
}) {
  const pathname = usePathname();
  // The menu is open for the page it was opened on, so it closes by itself after a navigation
  // (the layout, and so this component, stays mounted between pages).
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const setOpen = (value: boolean) => setOpenOn(value ? pathname : null);
  const panelId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenOn(null);
        buttonRef.current?.focus();
      }
    };
    const onPointer = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpenOn(null);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="lg:hidden">
      <button
        ref={buttonRef}
        type="button"
        className={buttonVariants({ variant: "ghost", size: "icon" })}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={open ? closeLabel : openLabel}
        onClick={() => setOpen(!open)}
      >
        {open ? <X /> : <Menu />}
      </button>
      <div
        id={panelId}
        hidden={!open}
        className="absolute inset-x-0 top-full border-b border-border bg-surface shadow-[var(--shadow-raised)]"
      >
        <nav aria-label={label} className="mx-auto max-w-6xl px-4 py-3 sm:px-6">
          <ul className="grid gap-1">
            {links.map((l) => {
              const current = isCurrent(pathname, l.href);
              return (
                <li key={l.href}>
                  <Link
                    href={l.href}
                    aria-current={current ? "page" : undefined}
                    onClick={() => setOpen(false)}
                    className={cn(
                      "flex min-h-12 items-center rounded-md px-3 text-base font-medium hover:bg-surface-2",
                      current && "bg-primary-soft text-primary-soft-foreground",
                    )}
                  >
                    {l.label}
                  </Link>
                </li>
              );
            })}
          </ul>
          <div className="mt-3 flex items-center justify-between gap-2 border-t border-border pt-3">
            <Button asChild variant="outline">
              <Link href={login.href} onClick={() => setOpen(false)}>
                {login.label}
              </Link>
            </Button>
            <LanguageSwitch />
          </div>
        </nav>
      </div>
    </div>
  );
}
