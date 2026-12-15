/*
 * Daftar service worker. Registered in production only (src/components/shell/sw-registrar.tsx).
 *
 * - Cache-first for build assets (/_next/static, content-hashed) and /icons.
 * - Network-first for page navigations, falling back to the precached /offline page.
 * - Nothing else is ever stored: no page HTML (signed-in pages are personal), no /app data, no /api,
 *   no public invoice / order / quotation links, no RSC payloads.
 *
 * Bump VERSION whenever this file changes; old caches are deleted on activate.
 */
const VERSION = "2026-12-15.1";
const CACHE_PREFIX = "daftar-";
const STATIC_CACHE = `${CACHE_PREFIX}static-${VERSION}`;
const OFFLINE_CACHE = `${CACHE_PREFIX}offline-${VERSION}`;
const OFFLINE_URL = "/offline";
const PRECACHE_OPTIONAL = ["/icons/icon-192.png", "/icons/logo.svg"];
const MAX_STATIC_ENTRIES = 250;

/** Paths whose responses must never be cached (a navigation to them may still fall back to /offline). */
const PRIVATE_PREFIXES = ["/app", "/admin", "/api", "/invoice", "/order", "/quote", "/onboarding", "/auth"];

function isPrivatePath(pathname) {
  return PRIVATE_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** "static" | "navigate" | "bypass" for a request. Exposed for unit tests. */
function strategyFor(request) {
  if (request.method !== "GET") return "bypass";
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return "bypass";
  if (request.mode === "navigate") return "navigate";
  if (isPrivatePath(url.pathname)) return "bypass";
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/")) return "static";
  return "bypass";
}

async function trimCache(cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - maxEntries; i++) await cache.delete(keys[i]);
}

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok && response.type === "basic") {
    const cache = await caches.open(STATIC_CACHE);
    await cache.put(request, response.clone());
    trimCache(STATIC_CACHE, MAX_STATIC_ENTRIES).catch(() => {});
  }
  return response;
}

async function offlineResponse() {
  const cached = await caches.match(OFFLINE_URL, { cacheName: OFFLINE_CACHE });
  if (!cached) {
    return new Response("Offline", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
  // A redirected response can't answer a navigation; copy it into a fresh one.
  if (!cached.redirected) return cached;
  return new Response(await cached.blob(), { status: cached.status, statusText: cached.statusText, headers: cached.headers });
}

async function networkFirstNavigation(event) {
  try {
    const preloaded = await event.preloadResponse;
    if (preloaded) return preloaded;
    return await fetch(event.request);
  } catch {
    return offlineResponse();
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const offline = await caches.open(OFFLINE_CACHE);
      await offline.add(new Request(OFFLINE_URL, { cache: "reload" }));
      // Precache the stylesheets the offline page uses, so it looks right without a connection.
      const page = await offline.match(OFFLINE_URL);
      const html = page ? await page.text() : "";
      const assets = Array.from(html.matchAll(/href="(\/_next\/static\/[^"?#]+\.css)"/g), (m) => m[1]);
      const statics = await caches.open(STATIC_CACHE);
      await Promise.all([...assets, ...PRECACHE_OPTIONAL].map((url) => statics.add(url).catch(() => {})));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([STATIC_CACHE, OFFLINE_CACHE]);
      const names = await caches.keys();
      await Promise.all(names.filter((n) => n.startsWith(CACHE_PREFIX) && !keep.has(n)).map((n) => caches.delete(n)));
      if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const strategy = strategyFor(event.request);
  if (strategy === "static") event.respondWith(cacheFirst(event.request));
  else if (strategy === "navigate") event.respondWith(networkFirstNavigation(event));
  // "bypass": let the browser handle it normally (no cache involved).
});
