"use client";

import { useEffect } from "react";
import ar from "@messages/ar/common.json";
import en from "@messages/en/common.json";
import "./globals.css";

/**
 * Last-resort boundary when the root layout itself fails. It replaces the whole document, so it has no
 * locale or message provider: it shows the message in Arabic and English and applies the saved theme.
 */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
    try {
      const theme = localStorage.getItem("daftar-theme") ?? "system";
      const dark = theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
      document.documentElement.classList.toggle("dark", dark);
    } catch {
      // Storage can be unavailable (private mode); the light theme is fine.
    }
  }, [error]);

  return (
    <html lang="ar" dir="rtl">
      <body>
        <title>{`${ar.errorTitle} · ${en.errorTitle}`}</title>
        <main className="flex min-h-dvh items-center justify-center px-4 py-12" style={{ fontFamily: "system-ui, sans-serif" }}>
          <div role="alert" className="w-full max-w-md text-center">
            <h1 className="text-2xl font-bold">{ar.errorTitle}</h1>
            <p className="mt-2 text-muted">{ar.errorBody}</p>
            <div lang="en" dir="ltr" className="mt-6 border-t border-border pt-6">
              <h2 className="text-xl font-bold">{en.errorTitle}</h2>
              <p className="mt-2 text-muted">{en.errorBody}</p>
            </div>
            <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
              <button
                type="button"
                onClick={() => retry()}
                className="inline-flex h-12 items-center justify-center rounded-md bg-primary px-6 font-medium text-primary-foreground hover:bg-primary-hover"
              >
                {ar.retry} · <span lang="en">{en.retry}</span>
              </button>
              {/* A full page load, not client navigation: the root layout itself failed. */}
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
              <a
                href="/"
                className="inline-flex h-12 items-center justify-center rounded-md border border-border-strong bg-surface px-6 font-medium hover:bg-surface-2"
              >
                {ar.goHome} · <span lang="en">{en.goHome}</span>
              </a>
            </div>
          </div>
        </main>
      </body>
    </html>
  );
}
