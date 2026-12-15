import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { ArrowRight, ShieldCheck } from "lucide-react";
import { getProfile, getSessionUser } from "@/server/auth";
import { Wordmark } from "@/components/shell/logo";
import { LanguageSwitch } from "@/components/shell/language-switch";
import { ClientMessages } from "@/i18n/client-messages";
import { AdminNav, ADMIN_NAV } from "./_components/admin-nav";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin");
  return { title: { default: t("title"), template: `%s · ${t("title")}` }, robots: { index: false, follow: false } };
}

/**
 * Platform admin shell. Only for profiles.is_platform_admin (others get a 404). Without a verified second
 * factor (aal2) only /admin/verify renders. Every page and action re-checks (requireAdmin / assertAdmin).
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=/admin");
  const profile = await getProfile();
  if (!profile?.isPlatformAdmin) notFound();
  const t = await getTranslations("admin");
  const locale = await getLocale();

  if (user.aal !== "aal2") {
    return (
      <div className="min-h-dvh bg-background">
        <header className="flex items-center justify-between gap-3 border-b border-border bg-surface px-4 py-3">
          <Wordmark locale={locale} />
          <LanguageSwitch compact />
        </header>
        <main className="mx-auto max-w-lg px-4 py-8">
          <ClientMessages area="admin">{children}</ClientMessages>
        </main>
      </div>
    );
  }

  const labels = Object.fromEntries(ADMIN_NAV.map((n) => [n.key, t(`nav.${n.key}`)])) as Record<(typeof ADMIN_NAV)[number]["key"], string>;
  return (
    <div className="min-h-dvh bg-background">
      <a href="#admin-main" className="sr-only focus:not-sr-only focus:fixed focus:start-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2">
        {t("skip")}
      </a>
      <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-border bg-surface/95 px-4 py-3 backdrop-blur">
        <div className="flex min-w-0 items-center gap-3">
          <Wordmark locale={locale} />
          <span className="hidden items-center gap-1 rounded-full bg-secondary-soft px-2.5 py-0.5 text-xs font-medium text-secondary-foreground sm:inline-flex">
            <ShieldCheck className="size-3.5" aria-hidden />
            {t("title")}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <LanguageSwitch compact />
          <Link href="/app/dashboard" className="inline-flex min-h-11 items-center gap-1 rounded-md px-3 text-sm text-primary hover:bg-surface-2">
            {t("backToApp")}
            <ArrowRight className="size-4 rtl:rotate-180" aria-hidden />
          </Link>
        </div>
      </header>
      <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-4 lg:flex-row lg:gap-6 lg:py-6">
        <aside className="lg:w-52 lg:shrink-0">
          <AdminNav labels={labels} label={t("navLabel")} />
        </aside>
        <main id="admin-main" className="min-w-0 flex-1 pb-16">
          <ClientMessages area="admin">{children}</ClientMessages>
        </main>
      </div>
    </div>
  );
}
