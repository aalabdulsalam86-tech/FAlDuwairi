import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { Wordmark } from "@/components/shell/logo";
import { LanguageSwitch } from "@/components/shell/language-switch";
import { NAV_LINKS } from "./site";
import { DesktopNav, MobileNav } from "./site-nav";

/** Marketing header: brand, page links, log in and the main call to action. Not personalized, so it stays fast. */
export async function SiteHeader() {
  const t = await getTranslations("landing.nav");
  const locale = await getLocale();
  const links = NAV_LINKS.map((l) => ({ href: l.href, label: t(l.key) }));
  return (
    <header className="sticky top-0 z-40 border-b border-border/80 bg-background/90 backdrop-blur-md supports-[backdrop-filter]:bg-background/75">
      <div className="relative mx-auto flex h-16 max-w-6xl items-center gap-2 px-4 sm:px-6">
        <Link href="/" aria-label={t("home")} className="-ms-1 flex h-11 items-center rounded-md px-1">
          <Wordmark locale={locale} />
        </Link>
        <div className="ms-4">
          <DesktopNav links={links} label={t("main")} />
        </div>
        <div className="ms-auto flex items-center gap-1.5">
          <div className="hidden lg:block">
            <LanguageSwitch compact />
          </div>
          <Button asChild variant="ghost" className="hidden sm:inline-flex">
            <Link href="/login">{t("login")}</Link>
          </Button>
          <Button asChild size="md" className="px-3 sm:px-4">
            <Link href="/register">{t("start")}</Link>
          </Button>
          <MobileNav
            links={links}
            label={t("main")}
            openLabel={t("menu")}
            closeLabel={t("closeMenu")}
            login={{ href: "/login", label: t("login") }}
          />
        </div>
      </div>
    </header>
  );
}
