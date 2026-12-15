"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Building2, Database, KeyRound, MessageCircle, Receipt, Trash2, Truck, User, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

const ICONS = {
  business: Building2,
  delivery: Truck,
  invoices: Receipt,
  templates: MessageCircle,
  data: Database,
  profile: User,
  security: KeyRound,
  danger: Trash2,
} satisfies Record<string, LucideIcon>;

export interface SettingsNavGroup {
  label: string;
  items: { href: string; label: string; icon: keyof typeof ICONS }[];
}

/** Section links: a scrollable row on phones, a side list on large screens. */
export function SettingsNav({ label, groups }: { label: string; groups: SettingsNavGroup[] }) {
  const pathname = usePathname();
  return (
    <nav aria-label={label} className="-mx-4 overflow-x-auto px-4 lg:sticky lg:top-20 lg:mx-0 lg:overflow-visible lg:px-0">
      <div className="flex gap-4 lg:flex-col">
        {groups.map((g) => (
          <div key={g.label} className="flex shrink-0 items-center gap-1 lg:flex-col lg:items-stretch">
            <p className="hidden px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-muted lg:block">{g.label}</p>
            <ul className="flex gap-1 lg:flex-col">
              {g.items.map((item) => {
                const Icon = ICONS[item.icon];
                const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                return (
                  <li key={item.href} className="shrink-0">
                    <Link
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex min-h-11 items-center gap-2 whitespace-nowrap rounded-md px-3 text-sm font-medium transition-colors",
                        active ? "bg-primary-soft text-primary-soft-foreground" : "text-muted hover:bg-surface-2 hover:text-foreground",
                        item.icon === "danger" && !active && "hover:text-danger-text",
                      )}
                    >
                      <Icon className="size-4 shrink-0" aria-hidden />
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </nav>
  );
}
