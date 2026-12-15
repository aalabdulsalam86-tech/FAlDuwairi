import type { MetadataRoute } from "next";
import ar from "@messages/ar/landing.json";
import nav from "@messages/ar/nav.json";

/** Web app manifest (installable PWA). Arabic is the default language of the app. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/app/dashboard",
    name: "دفتر",
    short_name: "دفتر",
    description: ar.meta.description,
    lang: "ar",
    dir: "rtl",
    start_url: "/app/dashboard",
    scope: "/",
    display: "standalone",
    theme_color: "#F7F9F8",
    background_color: "#F7F9F8",
    categories: ["business", "productivity", "finance"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/icons/logo.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
    ],
    shortcuts: [
      { name: nav.newOrder, short_name: nav.newOrder, url: "/app/orders/new", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: nav.orders, short_name: nav.orders, url: "/app/orders", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
    ],
  };
}
