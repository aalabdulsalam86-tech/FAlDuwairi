import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Wordmark } from "@/components/shell/logo";
import { LanguageSwitch } from "@/components/shell/language-switch";
import { ClientMessages } from "@/i18n/client-messages";

export const dynamic = "force-dynamic";

/** Public shell for invitation links: logo, language switch, one centred card. */
export default async function InviteLayout({ children }: { children: React.ReactNode }) {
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
          <ClientMessages area="invite">{children}</ClientMessages>
        </div>
      </main>
    </div>
  );
}
