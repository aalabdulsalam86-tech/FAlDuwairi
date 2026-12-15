import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Logo } from "@/components/shell/logo";
import { Button } from "@/components/ui/button";

/** 404 for unknown URLs and notFound() calls. Server-only markup: it ships with every route, so no client code. */
export default async function NotFound() {
  const [t, tl] = await Promise.all([getTranslations("common"), getTranslations("landing")]);
  return (
    <main id="main" className="flex min-h-dvh items-center justify-center px-4 py-12">
      <div className="w-full max-w-md text-center">
        <Link href="/" aria-label={tl("nav.home")} className="mx-auto inline-flex rounded-xl">
          <Logo className="size-12" />
        </Link>
        <p className="num mt-8 text-6xl font-bold text-primary" aria-hidden>
          404
        </p>
        <h1 className="mt-3 text-2xl font-bold">{t("notFoundTitle")}</h1>
        <p className="mt-2 text-muted">{t("notFoundBody")}</p>
        <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
          <Button asChild size="lg">
            <Link href="/">{t("goHome")}</Link>
          </Button>
          <Button asChild size="lg" variant="outline">
            <Link href="/app/dashboard">{tl("notFound.openApp")}</Link>
          </Button>
        </div>
      </div>
    </main>
  );
}
