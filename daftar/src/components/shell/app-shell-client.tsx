"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import {
  Bell,
  Building2,
  Check,
  ChevronsUpDown,
  CreditCard,
  FileText,
  LogOut,
  Menu,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  ReceiptText,
  Shield,
  ShoppingBag,
  UserPlus,
  FlaskConical,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Drawer, DrawerContent } from "@/components/ui/drawer";
import { signOutAction, switchBusinessAction } from "@/app/actions/session";
import { openDemoAction } from "@/app/actions/demo";
import { Logo } from "./logo";
import { NavIcon } from "./nav-icon";
import type { NavIcon as NavIconKey } from "./nav-config";
import { LanguageSwitch } from "./language-switch";

export interface ShellNavItem {
  key: NavIconKey;
  href: string;
  label: string;
  group: string;
}

export interface QuickAction {
  key: "order" | "customer" | "expense" | "payment" | "product" | "invoice";
  href: string;
  label: string;
}

export interface ShellProps {
  nav: ShellNavItem[];
  groups: Record<string, string>;
  quickActions: QuickAction[];
  business: { id: string; name: string; isDemo: boolean; logoUrl: string | null };
  memberships: { id: string; name: string; isDemo: boolean }[];
  user: { email: string; name: string | null; isAdmin: boolean };
  unreadCount: number;
  canAddBusiness: boolean;
  demoEnabled: boolean;
}

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(href + "/");
}

const QUICK_ICONS = {
  order: ShoppingBag,
  customer: UserPlus,
  expense: ReceiptText,
  payment: CreditCard,
  product: Package,
  invoice: FileText,
} as const;

export function Sidebar({ nav, groups, business }: Pick<ShellProps, "nav" | "groups" | "business">) {
  const t = useTranslations("nav");
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- browser-only preference
    setCollapsed(localStorage.getItem("daftar-sidebar") === "collapsed");
  }, []);
  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    localStorage.setItem("daftar-sidebar", next ? "collapsed" : "expanded");
  };
  const grouped = Object.keys(groups).map((g) => ({ key: g, label: groups[g], items: nav.filter((n) => n.group === g) }));
  return (
    <aside
      className={cn(
        "sticky top-0 hidden h-dvh shrink-0 flex-col border-e border-border bg-surface transition-[width] lg:flex",
        collapsed ? "w-[76px]" : "w-64",
      )}
      aria-label={t("mainMenu")}
    >
      <div className={cn("flex h-16 items-center gap-2 border-b border-border px-4", collapsed && "justify-center px-2")}>
        <Link href="/app/dashboard" className="flex min-w-0 items-center gap-2.5" aria-label={business.name}>
          <Logo className="size-9 shrink-0" />
          {collapsed ? null : <span className="truncate font-bold">{business.name}</span>}
        </Link>
      </div>
      <nav className="flex-1 overflow-y-auto px-3 py-3">
        {grouped.map((g) =>
          g.items.length === 0 ? null : (
            <div key={g.key} className="mb-4">
              {collapsed ? null : <p className="mb-1 px-3 text-xs font-medium text-muted">{g.label}</p>}
              <ul className="flex flex-col gap-0.5">
                {g.items.map((item) => {
                  const active = isActive(pathname, item.href);
                  return (
                    <li key={item.key}>
                      <Link
                        href={item.href}
                        aria-current={active ? "page" : undefined}
                        title={collapsed ? item.label : undefined}
                        className={cn(
                          "flex h-10 items-center gap-3 rounded-md px-3 text-[15px] text-foreground/80 transition-colors hover:bg-surface-2 hover:text-foreground",
                          active && "bg-primary-soft font-medium text-primary-soft-foreground hover:bg-primary-soft",
                          collapsed && "justify-center px-0",
                        )}
                      >
                        <NavIcon name={item.key} className="size-[18px] shrink-0" />
                        {collapsed ? <span className="sr-only">{item.label}</span> : <span className="truncate">{item.label}</span>}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ),
        )}
      </nav>
      <div className="border-t border-border p-3">
        <Button variant="ghost" size="sm" className="w-full justify-start" onClick={toggle} aria-label={collapsed ? t("expand") : t("collapse")}>
          {collapsed ? <PanelLeftOpen className="rtl:-scale-x-100" /> : <PanelLeftClose className="rtl:-scale-x-100" />}
          {collapsed ? null : <span>{t("collapse")}</span>}
        </Button>
      </div>
    </aside>
  );
}

export function Header(props: ShellProps & { title?: string }) {
  const t = useTranslations("nav");
  const [pending, start] = useTransition();
  const [moreOpen, setMoreOpen] = useState(false);
  const pathname = usePathname();
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-surface/95 backdrop-blur safe-top">
      <div className="flex h-14 items-center gap-2 px-3 sm:h-16 sm:px-5">
        <Button variant="ghost" size="icon" className="lg:hidden" aria-label={t("mainMenu")} onClick={() => setMoreOpen(true)}>
          <Menu />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="flex min-h-11 min-w-0 items-center gap-2 rounded-md px-2 text-start hover:bg-surface-2"
              aria-label={t("switchBusiness")}
            >
              <span className="lg:hidden">
                <Logo className="size-8" />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[15px] font-semibold leading-tight">{props.business.name}</span>
              </span>
              <ChevronsUpDown className="size-4 shrink-0 text-muted" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-64">
            <DropdownMenuLabel>{t("switchBusiness")}</DropdownMenuLabel>
            {props.memberships.map((m) => (
              <DropdownMenuItem key={m.id} disabled={pending} onSelect={() => start(() => switchBusinessAction(m.id))}>
                {m.isDemo ? <FlaskConical /> : <Building2 />}
                <span className="flex-1 truncate">{m.name}</span>
                {m.id === props.business.id ? <Check className="!text-primary" /> : null}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            {props.canAddBusiness ? (
              <DropdownMenuItem asChild>
                <Link href="/onboarding?new=1">
                  <Plus />
                  {t("addBusiness")}
                </Link>
              </DropdownMenuItem>
            ) : null}
            {props.demoEnabled && !props.memberships.some((m) => m.isDemo) ? (
              <DropdownMenuItem disabled={pending} onSelect={() => start(() => openDemoAction())}>
                <FlaskConical />
                {t("openDemo")}
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
        <div className="ms-auto flex items-center gap-1">
          <LanguageSwitch compact />
          <Button variant="ghost" size="icon" asChild>
            <Link href="/app/notifications" aria-label={t("notifications")} className="relative">
              <Bell />
              {props.unreadCount > 0 ? (
                <span className="num absolute end-1.5 top-1.5 flex min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-bold leading-4 text-white">
                  {props.unreadCount > 99 ? "99+" : props.unreadCount}
                </span>
              ) : null}
            </Link>
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="flex size-11 items-center justify-center rounded-full"
                aria-label={t("profile")}
              >
                <span className="flex size-9 items-center justify-center rounded-full bg-primary-soft text-sm font-bold text-primary-soft-foreground">
                  {(props.user.name ?? props.user.email).slice(0, 1).toUpperCase()}
                </span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuLabel className="truncate">{props.user.email}</DropdownMenuLabel>
              <DropdownMenuItem asChild>
                <Link href="/app/settings">
                  <NavIcon name="settings" />
                  {t("settings")}
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href="/app/subscription">
                  <NavIcon name="subscription" />
                  {t("subscription")}
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href="/app/help">
                  <NavIcon name="help" />
                  {t("help")}
                </Link>
              </DropdownMenuItem>
              {props.user.isAdmin ? (
                <DropdownMenuItem asChild>
                  <Link href="/admin/dashboard">
                    <Shield />
                    {t("admin")}
                  </Link>
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => start(() => signOutAction("local"))}>
                <LogOut className="rtl:-scale-x-100" />
                {t("signOut")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      <MoreSheet open={moreOpen} onOpenChange={setMoreOpen} nav={props.nav} groups={props.groups} pathname={pathname} />
    </header>
  );
}

function MoreSheet({
  open,
  onOpenChange,
  nav,
  groups,
  pathname,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  nav: ShellNavItem[];
  groups: Record<string, string>;
  pathname: string;
}) {
  const t = useTranslations("nav");
  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent title={t("more")}>
        {Object.keys(groups).map((g) => {
          const items = nav.filter((n) => n.group === g);
          if (items.length === 0) return null;
          return (
            <div key={g} className="mb-4">
              <p className="mb-2 text-xs font-medium text-muted">{groups[g]}</p>
              <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {items.map((item) => (
                  <li key={item.key}>
                    <Link
                      href={item.href}
                      onClick={() => onOpenChange(false)}
                      aria-current={isActive(pathname, item.href) ? "page" : undefined}
                      className={cn(
                        "flex min-h-20 flex-col items-center justify-center gap-1.5 rounded-lg border border-border bg-surface px-2 py-3 text-center text-sm",
                        isActive(pathname, item.href) && "border-primary bg-primary-soft text-primary-soft-foreground",
                      )}
                    >
                      <NavIcon name={item.key} className="size-5" />
                      <span className="leading-tight">{item.label}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </DrawerContent>
    </Drawer>
  );
}

export function MobileNav({ nav, groups, quickActions }: Pick<ShellProps, "nav" | "groups" | "quickActions">) {
  const t = useTranslations("nav");
  const pathname = usePathname();
  const [addOpen, setAddOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const has = (key: NavIconKey) => nav.some((n) => n.key === key);
  const tab = (key: NavIconKey, href: string, label: string) => {
    const active = isActive(pathname, href);
    return (
      <Link
        href={href}
        aria-current={active ? "page" : undefined}
        className={cn("flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] text-muted", active && "font-semibold text-primary")}
      >
        <NavIcon name={key} className="size-[22px]" />
        <span>{label}</span>
      </Link>
    );
  };
  return (
    <>
      <nav aria-label={t("mainMenu")} className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface/95 backdrop-blur safe-bottom lg:hidden">
        <div className="mx-auto flex max-w-lg items-stretch px-1">
          {tab("home", "/app/dashboard", t("home"))}
          {has("orders") ? tab("orders", "/app/orders", t("orders")) : <span className="flex-1" />}
          <div className="flex flex-1 items-center justify-center">
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              aria-label={t("quickAdd")}
              aria-haspopup="dialog"
              className="-mt-6 flex size-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-[var(--shadow-raised)] ring-4 ring-background transition-transform active:scale-95"
            >
              <Plus className="size-7" />
            </button>
          </div>
          {has("customers") ? tab("customers", "/app/customers", t("customers")) : <span className="flex-1" />}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            className="flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] text-muted"
          >
            <Menu className="size-[22px]" />
            <span>{t("more")}</span>
          </button>
        </div>
      </nav>
      <Drawer open={addOpen} onOpenChange={setAddOpen}>
        <DrawerContent title={t("quickAdd")}>
          <ul className="grid grid-cols-2 gap-2">
            {quickActions.map((a) => {
              const Icon = QUICK_ICONS[a.key];
              return (
                <li key={a.key}>
                  <Link
                    href={a.href}
                    onClick={() => setAddOpen(false)}
                    className="flex min-h-16 items-center gap-3 rounded-lg border border-border bg-surface px-4 text-[15px] font-medium hover:bg-surface-2"
                  >
                    <span className="flex size-10 items-center justify-center rounded-full bg-primary-soft text-primary">
                      <Icon className="size-5" />
                    </span>
                    {a.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </DrawerContent>
      </Drawer>
      <MoreSheet open={moreOpen} onOpenChange={setMoreOpen} nav={nav} groups={groups} pathname={pathname} />
    </>
  );
}

export function DesktopQuickAdd({ quickActions }: Pick<ShellProps, "quickActions">) {
  const t = useTranslations("nav");
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button className="hidden lg:inline-flex">
          <Plus />
          {t("quickAdd")}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {quickActions.map((a) => {
          const Icon = QUICK_ICONS[a.key];
          return (
            <DropdownMenuItem key={a.key} asChild>
              <Link href={a.href}>
                <Icon />
                {a.label}
              </Link>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
