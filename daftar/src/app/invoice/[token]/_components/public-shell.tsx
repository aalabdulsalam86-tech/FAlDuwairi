import "server-only";
import { getTranslations } from "next-intl/server";
import { AtSign, Phone } from "lucide-react";
import { LanguageSwitch } from "@/components/shell/language-switch";
import { Logo } from "@/components/shell/logo";
import { hit, clientIp } from "@/server/rate-limit";
import { formatPhone } from "@/lib/phone";

/** Requests per minute per IP across the public pages (invoice, order, quote, store). */
const PUBLIC_LIMIT = 60;

export async function publicRateOk(scope: string): Promise<boolean> {
  return hit(`pub:${scope}:${await clientIp()}`, PUBLIC_LIMIT, 60);
}

/** Shared chrome for public customer pages: the business name, the page, a contact line and "via Daftar". */
export async function PublicShell({
  business,
  children,
  wide = false,
  isPrivate = true,
}: {
  business: { name: string; phone: string | null; instagram: string | null } | null;
  children: React.ReactNode;
  wide?: boolean;
  /** Token pages are private to the customer; the storefront is not. */
  isPrivate?: boolean;
}) {
  const t = await getTranslations("publicPages");
  const instagram = business?.instagram?.replace(/^@/, "").trim() || null;
  return (
    <div className="flex min-h-dvh flex-col bg-surface-2/60">
      <header className="border-b border-border bg-surface print:hidden">
        <div className={`mx-auto flex min-h-14 items-center justify-between gap-3 px-4 ${wide ? "max-w-5xl" : "max-w-3xl"}`}>
          <p className="min-w-0 truncate font-semibold">{business?.name ?? ""}</p>
          <LanguageSwitch compact />
        </div>
      </header>
      <main id="main" className={`mx-auto w-full flex-1 px-4 py-5 sm:py-8 ${wide ? "max-w-5xl" : "max-w-3xl"}`}>
        {children}
      </main>
      <footer className="border-t border-border bg-surface print:hidden">
        <div className={`mx-auto flex flex-col gap-2 px-4 py-4 text-sm text-muted ${wide ? "max-w-5xl" : "max-w-3xl"}`}>
          {business && (business.phone || instagram) ? (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span>{t("contact", { business: business.name })}</span>
              {business.phone ? (
                <a href={`tel:${business.phone}`} className="num inline-flex min-h-11 items-center gap-1 text-foreground hover:underline" dir="ltr">
                  <Phone className="size-4" aria-hidden />
                  {formatPhone(business.phone)}
                </a>
              ) : null}
              {instagram ? (
                <a
                  href={`https://instagram.com/${encodeURIComponent(instagram)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center gap-1 text-foreground hover:underline"
                >
                  <AtSign className="size-4" aria-hidden />
                  <span className="sr-only">{t("store.instagram")}</span>
                  <span dir="ltr">{instagram}</span>
                </a>
              ) : null}
            </div>
          ) : null}
          {isPrivate ? <p className="text-xs">{t("privateNote")}</p> : null}
          <p className="flex items-center gap-1.5 text-xs">
            <Logo className="size-4" />
            {t("poweredBy")}
          </p>
        </div>
      </footer>
    </div>
  );
}

export async function TooManyRequests() {
  const t = await getTranslations("publicPages");
  return (
    <main id="main" className="flex min-h-dvh items-center justify-center px-4">
      <div className="max-w-sm text-center" role="alert">
        <h1 className="text-xl font-bold">{t("tooManyTitle")}</h1>
        <p className="mt-2 text-muted">{t("tooManyBody")}</p>
      </div>
    </main>
  );
}
