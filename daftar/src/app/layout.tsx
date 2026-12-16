import type { Metadata, Viewport } from "next";
import { IBM_Plex_Sans_Arabic, Inter } from "next/font/google";
import { headers } from "next/headers";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getTranslations } from "next-intl/server";
import { dirFor } from "@/i18n/config";
import { pickClientMessages } from "@/i18n/client-messages";
import { Toaster } from "@/components/shell/toaster";
import { ServiceWorkerRegistrar } from "@/components/shell/sw-registrar";
import "./globals.css";
import "@/i18n/types";

const plexArabic = IBM_Plex_Sans_Arabic({
  // Only the Arabic files are preloaded; Latin text uses Inter (see --font-sans in globals.css).
  subsets: ["arabic"],
  // No 600: Arabic text marked semibold uses 700 (one font file fewer); Inter is variable and keeps 600 for Latin.
  weight: ["400", "500", "700"],
  variable: "--font-plex-arabic",
  display: "swap",
});
const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });

const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("landing.meta");
  const locale = await getLocale();
  return {
    metadataBase: new URL(APP_URL),
    title: { default: t("title"), template: `%s · ${locale === "ar" ? "دفتر" : "Daftar"}` },
    description: t("description"),
    applicationName: locale === "ar" ? "دفتر" : "Daftar",
    manifest: "/manifest.webmanifest",
    appleWebApp: { capable: true, title: locale === "ar" ? "دفتر" : "Daftar", statusBarStyle: "default" },
    formatDetection: { telephone: false },
    openGraph: {
      type: "website",
      siteName: "Daftar · دفتر",
      title: t("title"),
      description: t("description"),
      locale: locale === "ar" ? "ar_KW" : "en_US",
      alternateLocale: locale === "ar" ? "en_US" : "ar_KW",
      images: [{ url: "/icons/og.png", width: 1200, height: 630 }],
    },
    twitter: { card: "summary_large_image", title: t("title"), description: t("description") },
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F7F9F8" },
    { media: "(prefers-color-scheme: dark)", color: "#0D1412" },
  ],
};

// Applies the saved theme before first paint (no flash). Runs with the CSP nonce.
const themeScript = `(function(){try{var t=localStorage.getItem('daftar-theme')||'system';var d=t==='dark'||(t==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',d);}catch(e){}})();`;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  // Only the base namespaces go to the browser here; each area's layout adds what its client components use.
  const clientMessages = await pickClientMessages([]);
  return (
    <html lang={locale} dir={dirFor(locale)} className={`${plexArabic.variable} ${inter.variable}`} suppressHydrationWarning>
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <NextIntlClientProvider messages={clientMessages}>
          {children}
          <Toaster dir={dirFor(locale)} />
          <ServiceWorkerRegistrar />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
