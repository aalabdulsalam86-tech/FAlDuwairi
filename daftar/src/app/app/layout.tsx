import Link from "next/link";
import { NextIntlClientProvider } from "next-intl";
import { getTranslations } from "next-intl/server";
import { allClientMessagesExcept, APP_EXCLUDED_MESSAGES } from "@/i18n/client-messages";
import { AlertTriangle, FlaskConical } from "lucide-react";
import { requireBusiness } from "@/server/context";
import { tenantTx } from "@/server/context";
import { env } from "@/server/env";
import { hasFeature } from "@/lib/entitlements";
import { visibleNav } from "@/components/shell/nav-config";
import { DesktopQuickAdd, Header, MobileNav, Sidebar, type QuickAction } from "@/components/shell/app-shell-client";
import { DemoBannerActions } from "@/components/shell/demo-banner-actions";
import { AnnouncementBanner } from "./_components/announcement-banner";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireBusiness();
  const t = await getTranslations("nav");
  const tc = await getTranslations("common");
  const unreadCount = await tenantTx(ctx, async (tx) => {
    const [row] = await tx<{ count: number }[]>`
      select count(*)::int as count from app.notifications
      where business_id = ${ctx.business.id} and read_at is null
        and (user_id is null or user_id = ${ctx.userId})`;
    return row?.count ?? 0;
  });

  const nav = visibleNav(ctx.permissions).map((n) => ({ key: n.key, href: n.href, group: n.group, label: t(n.key === "home" ? "dashboard" : n.key) }));
  const groups = { sales: t("groups.sales"), money: t("groups.money"), operations: t("groups.operations"), account: t("groups.account") };
  const p = ctx.permissions;
  const ent = ctx.entitlements;
  const quickActions: QuickAction[] = [
    ...(p.has("orders.write") ? [{ key: "order" as const, href: "/app/orders/new", label: t("newOrder") }] : []),
    ...(p.has("customers.write") ? [{ key: "customer" as const, href: "/app/customers?new=1", label: t("newCustomer") }] : []),
    ...(p.has("expenses.write") && hasFeature(ent, "expenses") ? [{ key: "expense" as const, href: "/app/expenses?new=1", label: t("newExpense") }] : []),
    ...(p.has("payments.write") && hasFeature(ent, "payments") ? [{ key: "payment" as const, href: "/app/payments?new=1", label: t("newPayment") }] : []),
    ...(p.has("products.write") ? [{ key: "product" as const, href: "/app/products?new=1", label: t("newProduct") }] : []),
    ...(p.has("invoices.write") ? [{ key: "invoice" as const, href: "/app/invoices?new=1", label: t("newInvoice") }] : []),
  ];
  const ownsMultiple = hasFeature(ent, "multi_business");

  const shellProps = {
    nav,
    groups,
    quickActions,
    business: { id: ctx.business.id, name: ctx.business.name, isDemo: ctx.business.isDemo, logoUrl: null },
    memberships: ctx.memberships.map((m) => ({ id: m.id, name: m.name, isDemo: m.isDemo })),
    user: { email: ctx.profile.email, name: ctx.profile.fullName, isAdmin: ctx.profile.isPlatformAdmin },
    unreadCount,
    canAddBusiness: ownsMultiple && ctx.role === "owner",
    demoEnabled: env().DEMO_ENABLED,
  };

  const clientMessages = await allClientMessagesExcept(APP_EXCLUDED_MESSAGES);
  return (
    <NextIntlClientProvider messages={clientMessages}>
    <div className="flex min-h-dvh">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:start-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2">
        {tc("skipToContent")}
      </a>
      <Sidebar nav={nav} groups={groups} business={shellProps.business} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Header {...shellProps} />
        {ctx.business.isDemo ? (
          <div className="flex flex-wrap items-center gap-2 border-b border-secondary/40 bg-secondary-soft px-4 py-2 text-sm text-secondary-foreground">
            <FlaskConical className="size-4 shrink-0" />
            <span className="flex-1">{tc("demoBanner")}</span>
            <DemoBannerActions realBusinessId={ctx.memberships.find((m) => !m.isDemo)?.id ?? null} />
          </div>
        ) : null}
        {ctx.business.status === "suspended" ? (
          <div role="alert" className="flex items-center gap-2 border-b border-danger/30 bg-danger-soft px-4 py-2 text-sm text-danger-text">
            <AlertTriangle className="size-4 shrink-0" />
            {tc("suspendedBanner")}
          </div>
        ) : null}
        {!ctx.business.isDemo && ent.isTrial && ent.trialDaysLeft !== null && ent.trialDaysLeft <= 7 && p.has("billing.manage") ? (
          <div className="flex items-center gap-2 border-b border-info/20 bg-info-soft px-4 py-2 text-sm text-info">
            <span className="flex-1">{tc("trialBanner", { days: ent.trialDaysLeft })}</span>
            <Link href="/app/subscription" className="font-semibold underline underline-offset-4">
              {tc("upgrade")}
            </Link>
          </div>
        ) : null}
        {ent.inGracePeriod && p.has("billing.manage") ? (
          <div role="alert" className="flex items-center gap-2 border-b border-warning/30 bg-warning-soft px-4 py-2 text-sm text-warning-text">
            <AlertTriangle className="size-4 shrink-0" />
            <span className="flex-1">{tc("graceBanner")}</span>
            <Link href="/app/subscription" className="font-semibold underline underline-offset-4">
              {tc("upgrade")}
            </Link>
          </div>
        ) : null}
        <AnnouncementBanner />
        <main id="main" className="mx-auto w-full max-w-7xl flex-1 px-4 pb-28 pt-5 sm:px-6 lg:pb-10">
          <div className="mb-4 hidden justify-end lg:flex">
            <DesktopQuickAdd quickActions={quickActions} />
          </div>
          {children}
        </main>
      </div>
      <MobileNav nav={nav} groups={groups} quickActions={quickActions} />
    </div>
    </NextIntlClientProvider>
  );
}
