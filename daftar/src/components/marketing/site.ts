/** Shared constants for the public marketing site (navigation, sitemap, robots, SEO). */

/** Indexable public pages, in sitemap order. */
export const MARKETING_PATHS = ["/", "/features", "/pricing", "/about", "/faq", "/contact", "/privacy", "/terms"] as const;
export type MarketingPath = (typeof MARKETING_PATHS)[number];

/**
 * Paths crawlers must not visit: the signed-in app, admin, API, onboarding and public token links
 * (invoices, orders, quotations). "/app$" + "/app/" keep /apple-icon.png crawlable.
 */
export const ROBOTS_DISALLOW = ["/app$", "/app/", "/admin", "/api/", "/invoice", "/order", "/quote", "/onboarding"] as const;

/** Date the marketing and legal content was last revised (sitemap lastModified, legal pages). */
export const CONTENT_UPDATED = "2026-12-15";

export type NavKey = "features" | "pricing" | "about" | "faq" | "contact";

export const NAV_LINKS: readonly { key: NavKey; href: string }[] = [
  { key: "features", href: "/features" },
  { key: "pricing", href: "/pricing" },
  { key: "about", href: "/about" },
  { key: "faq", href: "/faq" },
  { key: "contact", href: "/contact" },
];

/** Absolute base URL of the site without a trailing slash (NEXT_PUBLIC_APP_URL). */
export function siteUrl(): string {
  const raw = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
  return raw.replace(/\/+$/, "");
}

export function absoluteUrl(path: string): string {
  return path === "/" ? siteUrl() : `${siteUrl()}${path}`;
}
