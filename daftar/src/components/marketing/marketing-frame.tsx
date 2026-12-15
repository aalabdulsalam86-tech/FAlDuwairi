import { getTranslations } from "next-intl/server";
import { SiteHeader } from "./site-header";
import { SiteFooter } from "./site-footer";

/** Header + main landmark + footer shared by the marketing pages and /demo. */
export async function MarketingFrame({ children }: { children: React.ReactNode }) {
  const tc = await getTranslations("common");
  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:start-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2 focus:shadow-[var(--shadow-raised)]"
      >
        {tc("skipToContent")}
      </a>
      <SiteHeader />
      <main id="main" tabIndex={-1} className="flex-1 outline-none">
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}
