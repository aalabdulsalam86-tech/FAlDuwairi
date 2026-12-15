"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  Building2,
  CreditCard,
  LayoutDashboard,
  LifeBuoy,
  Megaphone,
  ScrollText,
  TicketPercent,
  TrendingUp,
  Users,
} from "lucide-react";
import { cn } from "@/lib/utils";

export const ADMIN_NAV = [
  { key: "dashboard", href: "/admin/dashboard", icon: LayoutDashboard },
  { key: "businesses", href: "/admin/businesses", icon: Building2 },
  { key: "users", href: "/admin/users", icon: Users },
  { key: "subscriptions", href: "/admin/subscriptions", icon: CreditCard },
  { key: "revenue", href: "/admin/revenue", icon: TrendingUp },
  { key: "support", href: "/admin/support", icon: LifeBuoy },
  { key: "announcements", href: "/admin/announcements", icon: Megaphone },
  { key: "coupons", href: "/admin/coupons", icon: TicketPercent },
  { key: "audit", href: "/admin/audit", icon: ScrollText },
  { key: "health", href: "/admin/health", icon: Activity },
] as const;

export function AdminNav({ labels, label }: { labels: Record<(typeof ADMIN_NAV)[number]["key"], string>; label: string }) {
  const pathname = usePathname();
  return (
    <nav aria-label={label} className="-mx-4 overflow-x-auto px-4 lg:mx-0 lg:px-0">
      <ul className="flex gap-1 lg:flex-col">
        {ADMIN_NAV.map((item) => {
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          const Icon = item.icon;
          return (
            <li key={item.key}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-11 items-center gap-2 rounded-md px-3 text-sm whitespace-nowrap",
                  active ? "bg-primary-soft font-medium text-primary-soft-foreground" : "text-muted hover:bg-surface-2 hover:text-foreground",
                )}
              >
                <Icon className="size-4 shrink-0" aria-hidden />
                {labels[item.key]}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
