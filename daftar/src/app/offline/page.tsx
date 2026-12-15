import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { WifiOff } from "lucide-react";
import { Logo } from "@/components/shell/logo";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("landing.pages.offline");
  return { title: t("title"), description: t("description"), robots: { index: false, follow: false } };
}

/**
 * Shown by the service worker (public/sw.js) when a page can't load. It is precached at install time,
 * so it must work without JavaScript: "try again" is a plain link that reloads the address the visitor
 * asked for.
 */
export default async function OfflinePage() {
  const [t, tc] = await Promise.all([getTranslations("landing.offline"), getTranslations("common")]);
  return (
    <main id="main" className="flex min-h-dvh items-center justify-center px-4 py-12">
      <div className="w-full max-w-md text-center">
        <Logo className="mx-auto size-12" />
        <span className="mx-auto mt-8 flex size-14 items-center justify-center rounded-full bg-surface-2 text-muted">
          <WifiOff aria-hidden className="size-7" />
        </span>
        <h1 className="mt-5 text-2xl font-bold">{t("title")}</h1>
        <p className="mt-2 text-muted">{t("body")}</p>
        <a
          href=""
          className="mt-6 inline-flex h-12 items-center justify-center rounded-md bg-primary px-6 font-medium text-primary-foreground hover:bg-primary-hover"
        >
          {tc("retry")}
        </a>
        <section aria-labelledby="offline-works" className="mt-10 rounded-xl border border-border bg-surface p-5 text-start">
          <h2 id="offline-works" className="font-bold">
            {t("worksTitle")}
          </h2>
          <p className="mt-2 text-sm">{t("works")}</p>
          <p className="mt-2 text-sm text-muted">{t("notWorks")}</p>
        </section>
      </div>
    </main>
  );
}
