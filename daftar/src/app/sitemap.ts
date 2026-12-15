import type { MetadataRoute } from "next";
import { absoluteUrl, CONTENT_UPDATED, MARKETING_PATHS } from "@/components/marketing/site";

/** Public marketing pages only; the app, public token links and the API are never listed. */
export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date(`${CONTENT_UPDATED}T00:00:00Z`);
  return MARKETING_PATHS.map((path) => ({
    url: absoluteUrl(path),
    lastModified,
    changeFrequency: path === "/" || path === "/pricing" ? "weekly" : "monthly",
    priority: path === "/" ? 1 : path === "/pricing" || path === "/features" ? 0.8 : path === "/privacy" || path === "/terms" ? 0.3 : 0.6,
  }));
}
