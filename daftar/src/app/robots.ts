import type { MetadataRoute } from "next";
import { absoluteUrl, ROBOTS_DISALLOW } from "@/components/marketing/site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: [...ROBOTS_DISALLOW] }],
    sitemap: absoluteUrl("/sitemap.xml"),
  };
}
