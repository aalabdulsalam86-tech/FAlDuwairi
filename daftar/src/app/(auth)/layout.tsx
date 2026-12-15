import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Wordmark } from "@/components/shell/logo";
import { LanguageSwitch } from "@/components/shell/language-switch";
import { ClientMessages } from "@/i18n/client-messages";

export const dynamic = "force-dynamic";

/** Shell for sign-in, sign-up and recovery pages: logo, language switch, one centred card. */
export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  const t = await getTranslations("auth.shell");
  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="flex items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <Link href="/" className="inline-flex min-h-11 items-center rounded-md" aria-label={t("home")}>
          <Wordmark locale={locale} />
        </Link>
        <LanguageSwitch />
      </header>
      <main id="main" className="flex flex-1 justify-center px-4 pb-10 pt-2 sm:items-center sm:pt-0">
        <div className="w-full max-w-md">
          <ClientMessages area="auth">{children}</ClientMessages>
        </div>
      </main>
      <footer className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 px-4 pb-6 text-xs text-muted">
        <Link href="/terms" className="inline-flex min-h-11 items-center hover:text-foreground hover:underline">
          {t("terms")}
        </Link>
        <Link href="/privacy" className="inline-flex min-h-11 items-center hover:text-foreground hover:underline">
          {t("privacy")}
        </Link>
        <span className="num" dir="ltr">
          © {new Date().getFullYear()} {locale === "ar" ? "دفتر" : "Daftar"}
        </span>
      </footer>
    </div>
  );
}
