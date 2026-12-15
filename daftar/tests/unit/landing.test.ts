import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import arLanding from "@messages/ar/landing.json";
import enLanding from "@messages/en/landing.json";
import manifest from "@/app/manifest";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { addedFeatures, comparisonFeatures, normalizePlanRows, STATIC_PLANS } from "@/components/marketing/plan-catalog";
import { MARKETING_PATHS, ROBOTS_DISALLOW } from "@/components/marketing/site";
import { buildStructuredData, jsonLdString } from "@/components/marketing/structured-data";
import { FEATURE_MIN_PLAN, FEATURES, FREE_FEATURES, FREE_LIMITS, PLAN_IDS, TRIAL_PLAN } from "@/lib/entitlements";
import { CONTACT_LIMITS, MIN_FILL_MS, parseContactForm } from "@/server/services/contact";

const root = (path: string) => fileURLToPath(new URL(`../../${path}`, import.meta.url));

// ---------------------------------------------------------------------------------------------
// Plans: the static fallback must never show different numbers than the database seed.
// ---------------------------------------------------------------------------------------------

function seededPlans() {
  const sql = readFileSync(root("supabase/migrations/20261215000002_security_and_seed.sql"), "utf8");
  const block = sql.slice(sql.indexOf("insert into app.plans"), sql.indexOf(";", sql.indexOf("insert into app.plans")));
  const row = /\('(\w+)', '([^']+)', '([^']+)', (\d+), (\d+),\s*'(\{[^']+\})',\s*array\[([^\]]+)\], (\d+)\)/g;
  const plans = Array.from(block.matchAll(row), (m) => ({
    id: m[1],
    nameAr: m[2],
    nameEn: m[3],
    priceMonthlyMinor: Number(m[4]),
    priceYearlyMinor: Number(m[5]),
    limits: JSON.parse(m[6]!) as unknown,
    features: m[7]!.split(",").map((f) => f.trim().replace(/^'|'$/g, "")),
    sort: Number(m[8]),
  }));
  // Later migrations add or remove features with
  // `update app.plans set features = array_append|array_remove(features, 'x') where id in (...)`.
  const dir = root("supabase/migrations");
  const change = /update app\.plans set features = (array_append|array_remove)\(features, '(\w+)'\) where id in \(([^)]+)\)/g;
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    for (const m of readFileSync(`${dir}/${file}`, "utf8").matchAll(change)) {
      const ids = m[3]!.split(",").map((id) => id.trim().replace(/^'|'$/g, ""));
      for (const plan of plans) {
        if (!ids.includes(plan.id ?? "")) continue;
        plan.features = m[1] === "array_append" ? [...plan.features, m[2]!] : plan.features.filter((f) => f !== m[2]);
      }
    }
  }
  return plans;
}

describe("public plan catalog", () => {
  it("matches the seeded app.plans rows exactly", () => {
    const seed = seededPlans().sort((a, b) => a.sort - b.sort);
    expect(seed).toHaveLength(4);
    expect(STATIC_PLANS.map(({ currency: _c, ...p }) => p)).toEqual(seed.map(({ sort: _s, ...p }) => p));
  });

  it("uses the agreed prices (yearly = 10 months)", () => {
    expect(STATIC_PLANS.map((p) => [p.id, p.priceMonthlyMinor])).toEqual([
      ["free", 0],
      ["starter", 4990],
      ["business", 9990],
      ["pro", 19990],
    ]);
    for (const p of STATIC_PLANS) expect(p.priceYearlyMinor).toBe(p.priceMonthlyMinor * 10);
  });

  it("agrees with the entitlement rules the app enforces", () => {
    const free = STATIC_PLANS[0]!;
    expect(free.limits).toEqual(FREE_LIMITS);
    expect(free.features).toEqual([...FREE_FEATURES]);
    expect(STATIC_PLANS.map((p) => p.id)).toEqual([...PLAN_IDS]);
    expect(STATIC_PLANS.some((p) => p.id === TRIAL_PLAN)).toBe(true);
    for (const feature of FEATURES) {
      const cheapest = STATIC_PLANS.find((p) => p.features.includes(feature));
      expect(cheapest?.id, feature).toBe(FEATURE_MIN_PLAN[feature]);
    }
  });

  it("lists only what each plan adds, and every offered feature once in the comparison", () => {
    expect(addedFeatures(STATIC_PLANS, 0)).toEqual(STATIC_PLANS[0]!.features);
    expect(addedFeatures(STATIC_PLANS, 3)).toEqual(["multi_business"]);
    expect(comparisonFeatures(STATIC_PLANS)).toEqual([...FEATURES]);
  });

  it("has a pricing label for every feature in both languages", () => {
    for (const feature of FEATURES) {
      expect(arLanding.pricing.features[feature], `ar ${feature}`).toBeTruthy();
      expect(enLanding.pricing.features[feature], `en ${feature}`).toBeTruthy();
    }
  });

  it("rejects malformed database rows (the page then falls back to the static copy)", () => {
    const good = { ...STATIC_PLANS[1]!, currency: "kwd", features: [...STATIC_PLANS[1]!.features, "unknown_flag"] };
    const [normalized] = normalizePlanRows([good]);
    expect(normalized?.currency).toBe("KWD");
    expect(normalized?.features).not.toContain("unknown_flag");
    expect(normalizePlanRows([good, { ...good, priceMonthlyMinor: 4.99 }])).toEqual([]);
    expect(normalizePlanRows([{ ...good, id: "enterprise" }])).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
// SEO: structured data, sitemap, robots, manifest, OG images.
// ---------------------------------------------------------------------------------------------

describe("structured data", () => {
  const data = buildStructuredData({ baseUrl: "https://daftar.example", locale: "en", description: "d", plans: STATIC_PLANS });
  const json = JSON.stringify(data);

  it("has one offer per plan with decimal KWD prices", () => {
    const app = data["@graph"][1] as { offers: { price: string; priceCurrency: string; priceSpecification?: { price: string }[] }[] };
    expect(app.offers.map((o) => o.price)).toEqual(["0.000", "4.990", "9.990", "19.990"]);
    expect(app.offers.every((o) => o.priceCurrency === "KWD")).toBe(true);
    expect(app.offers[0]!.priceSpecification).toBeUndefined();
    expect(app.offers[1]!.priceSpecification?.map((s) => s.price)).toEqual(["4.990", "49.900"]);
  });

  it("makes no rating, review or social-profile claims", () => {
    for (const forbidden of ["aggregateRating", "review", "ratingValue", "sameAs"]) expect(json).not.toContain(forbidden);
  });

  it("serializes safely inside a script tag", () => {
    const out = jsonLdString({ text: "</script><script>alert(1)</script> & more" });
    expect(out).not.toMatch(/[<>&]/);
    expect(JSON.parse(out)).toEqual({ text: "</script><script>alert(1)</script> & more" });
  });
});

/** Google-style robots matching: prefix match, "$" anchors the end. */
function blocked(path: string): boolean {
  return ROBOTS_DISALLOW.some((rule) => (rule.endsWith("$") ? path === rule.slice(0, -1) : path.startsWith(rule)));
}

describe("sitemap and robots", () => {
  let previous: string | undefined;
  beforeEach(() => {
    previous = process.env.NEXT_PUBLIC_APP_URL;
    process.env.NEXT_PUBLIC_APP_URL = "https://daftar.example/";
  });
  afterEach(() => {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
    else process.env.NEXT_PUBLIC_APP_URL = previous;
  });

  it("lists the public marketing pages with absolute URLs", () => {
    const urls = sitemap().map((e) => e.url);
    expect(urls).toHaveLength(MARKETING_PATHS.length);
    expect(urls[0]).toBe("https://daftar.example");
    expect(urls).toContain("https://daftar.example/pricing");
    for (const url of urls) expect(url).toMatch(/^https:\/\/daftar\.example(\/[a-z]+)?$/);
  });

  it("keeps private areas out of the index without blocking root icons", () => {
    const rules = robots();
    expect(rules.sitemap).toBe("https://daftar.example/sitemap.xml");
    for (const path of ["/app", "/app/dashboard", "/admin", "/api/health", "/invoice/abc", "/order/abc", "/quote/abc", "/onboarding"]) {
      expect(blocked(path), path).toBe(true);
    }
    for (const path of [...MARKETING_PATHS, "/demo", "/apple-icon.png", "/icons/og.png", "/sitemap.xml"]) {
      expect(blocked(path), path).toBe(false);
    }
  });
});

describe("web app manifest", () => {
  const m = manifest();
  it("opens the app in Arabic, right to left, standalone", () => {
    expect(m).toMatchObject({ name: "دفتر", start_url: "/app/dashboard", display: "standalone", dir: "rtl", lang: "ar" });
  });
  it("has installable icons including a maskable one", () => {
    const icons = m.icons ?? [];
    expect(icons.some((i) => i.sizes === "192x192")).toBe(true);
    expect(icons.some((i) => i.sizes === "512x512" && i.purpose === "any")).toBe(true);
    expect(icons.some((i) => i.purpose === "maskable")).toBe(true);
  });
});

describe("Open Graph images", () => {
  it.each(["public/icons/og.png", "public/icons/og-en.png"])("%s is a 1200x630 PNG", (file) => {
    const png = readFileSync(root(file));
    expect(png.subarray(1, 4).toString("ascii")).toBe("PNG");
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
  });
});

// ---------------------------------------------------------------------------------------------
// Contact form validation.
// ---------------------------------------------------------------------------------------------

describe("contact form", () => {
  const now = 1_000_000;
  const base = { name: "  Sara   Ali ", contact: "sara@example.com", message: "I would like to know more about Daftar.", startedAt: String(now - 10_000) };

  it("accepts an email and tidies the name", () => {
    expect(parseContactForm(base, now)).toEqual({
      kind: "valid",
      data: { name: "Sara Ali", email: "sara@example.com", phone: null, message: base.message },
    });
  });

  it("accepts a phone number and normalizes it", () => {
    const parsed = parseContactForm({ ...base, contact: "+965 6512 3456" }, now);
    expect(parsed).toMatchObject({ kind: "valid", data: { email: null, phone: "+96565123456" } });
  });

  it("silently drops bots (honeypot or instant submit)", () => {
    expect(parseContactForm({ ...base, website: "https://spam.example" }, now)).toEqual({ kind: "spam" });
    expect(parseContactForm({ ...base, startedAt: String(now - MIN_FILL_MS + 1) }, now)).toEqual({ kind: "spam" });
  });

  it("reports field errors as error-message keys", () => {
    expect(parseContactForm({ startedAt: base.startedAt }, now)).toEqual({
      kind: "invalid",
      fieldErrors: { name: "requiredField", contact: "requiredField", message: "requiredField" },
    });
    expect(parseContactForm({ ...base, contact: "sara@", message: "hi" }, now)).toEqual({
      kind: "invalid",
      fieldErrors: { contact: "invalidContact", message: "messageTooShort" },
    });
    expect(parseContactForm({ ...base, contact: "12345" }, now)).toMatchObject({ fieldErrors: { contact: "invalidContact" } });
    expect(parseContactForm({ ...base, message: "x".repeat(CONTACT_LIMITS.message + 1) }, now)).toMatchObject({
      fieldErrors: { message: "tooLong" },
    });
  });
});

// ---------------------------------------------------------------------------------------------
// Service worker (public/sw.js) run in a sandbox with fake caches.
// ---------------------------------------------------------------------------------------------

const ORIGIN = "https://daftar.example";

interface FakeRequest {
  url: string;
  method: string;
  mode: string;
}

function loadServiceWorker(network: (url: string) => Promise<Response>) {
  const store = new Map<string, Map<string, Response>>();
  const writes: string[] = [];
  const keyOf = (r: string | FakeRequest) => (typeof r === "string" ? new URL(r, ORIGIN).href : r.url);
  const fetch = vi.fn((r: string | FakeRequest) => network(keyOf(r)));

  function cache(name: string) {
    let entries = store.get(name);
    if (!entries) store.set(name, (entries = new Map()));
    const map = entries;
    const put = async (r: string | FakeRequest, res: Response) => {
      writes.push(new URL(keyOf(r)).pathname);
      map.set(keyOf(r), res);
    };
    return {
      match: async (r: string | FakeRequest) => map.get(keyOf(r))?.clone(),
      put,
      add: async (r: string | FakeRequest) => {
        const res = await fetch(r);
        if (!res.ok) throw new TypeError("add failed");
        await put(r, res);
      },
      keys: async () => [...map.keys()].map((url) => ({ url })),
      delete: async (r: string | FakeRequest) => map.delete(keyOf(r)),
    };
  }

  const caches = {
    open: async (name: string) => cache(name),
    keys: async () => [...store.keys()],
    delete: async (name: string) => store.delete(name),
    match: async (r: string | FakeRequest, opts?: { cacheName?: string }) => {
      for (const name of opts?.cacheName ? [opts.cacheName] : [...store.keys()]) {
        const hit = store.get(name)?.get(keyOf(r));
        if (hit) return hit.clone();
      }
      return undefined;
    },
  };

  const listeners = new Map<string, (event: unknown) => void>();
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, fn: (event: unknown) => void) => listeners.set(type, fn),
    skipWaiting: vi.fn(async () => {}),
    clients: { claim: vi.fn(async () => {}) },
    registration: { navigationPreload: { enable: vi.fn(async () => {}) } },
  };
  class Request {
    url: string;
    method: string;
    mode: string;
    constructor(url: string, init?: { method?: string; mode?: string }) {
      this.url = new URL(url, ORIGIN).href;
      this.method = init?.method ?? "GET";
      this.mode = init?.mode ?? "cors";
    }
  }

  const context = vm.createContext({ self, caches, fetch, Request, Response, URL });
  vm.runInContext(readFileSync(root("public/sw.js"), "utf8"), context);

  async function lifecycle(type: "install" | "activate") {
    let pending: Promise<unknown> | undefined;
    listeners.get(type)!({ waitUntil: (p: Promise<unknown>) => (pending = p) });
    await pending;
  }

  async function request(path: string, init: { method?: string; mode?: string } = {}) {
    let response: Promise<Response> | undefined;
    const req = new Request(path, init);
    listeners.get("fetch")!({ request: req, preloadResponse: Promise.resolve(undefined), respondWith: (p: Promise<Response>) => (response = p) });
    return response ? await response : "bypass";
  }

  return {
    strategyFor: (path: string, init?: { method?: string; mode?: string }) =>
      (context.strategyFor as (r: FakeRequest) => string)(new Request(path, init)),
    lifecycle,
    request,
    store,
    writes,
    fetch,
    self,
  };
}

const offlineHtml = '<html><head><link rel="stylesheet" href="/_next/static/css/app.css"></head><body>offline</body></html>';

/** Same-origin responses, as a browser would type them ("basic"). */
function siteNetwork(url: string): Promise<Response> {
  const { pathname } = new URL(url);
  const res =
    pathname === "/offline"
      ? new Response(offlineHtml, { headers: { "Content-Type": "text/html" } })
      : new Response(`body of ${pathname}`);
  Object.defineProperty(res, "type", { value: "basic" });
  return Promise.resolve(res);
}

describe("service worker", () => {
  it("chooses a strategy per request and never caches private areas", () => {
    const sw = loadServiceWorker(siteNetwork);
    expect(sw.strategyFor("/_next/static/chunks/main.js")).toBe("static");
    expect(sw.strategyFor("/icons/icon-192.png")).toBe("static");
    expect(sw.strategyFor("/", { mode: "navigate" })).toBe("navigate");
    expect(sw.strategyFor("/app/orders", { mode: "navigate" })).toBe("navigate");
    for (const path of ["/app/orders?_rsc=1", "/api/health", "/invoice/t0k3n", "/order/t0k3n", "/quote/t0k3n", "/admin", "/pricing"]) {
      expect(sw.strategyFor(path), path).toBe("bypass");
    }
    expect(sw.strategyFor("/_next/static/chunks/main.js", { method: "POST" })).toBe("bypass");
    expect(sw.strategyFor("https://cdn.example/_next/static/x.js")).toBe("bypass");
  });

  it("precaches the offline page and its stylesheet, then activates immediately", async () => {
    const sw = loadServiceWorker(siteNetwork);
    await sw.lifecycle("install");
    expect(sw.writes).toEqual(expect.arrayContaining(["/offline", "/_next/static/css/app.css", "/icons/icon-192.png"]));
    expect(sw.self.skipWaiting).toHaveBeenCalled();
  });

  it("deletes old Daftar caches on activate and claims open pages", async () => {
    const sw = loadServiceWorker(siteNetwork);
    sw.store.set("daftar-static-old", new Map());
    sw.store.set("someone-else", new Map());
    await sw.lifecycle("install");
    await sw.lifecycle("activate");
    const names = [...sw.store.keys()];
    expect(names).not.toContain("daftar-static-old");
    expect(names).toContain("someone-else");
    expect(names.filter((n) => n.startsWith("daftar-"))).toHaveLength(2);
    expect(sw.self.clients.claim).toHaveBeenCalled();
  });

  it("serves navigations from the network without storing them, and /offline when offline", async () => {
    let online = true;
    const sw = loadServiceWorker((url) => (online ? siteNetwork(url) : Promise.reject(new TypeError("offline"))));
    await sw.lifecycle("install");
    sw.writes.length = 0;

    const page = await sw.request("/app/dashboard", { mode: "navigate" });
    expect(page).toBeInstanceOf(Response);
    expect(await (page as Response).text()).toBe("body of /app/dashboard");
    expect(sw.writes).toEqual([]);

    online = false;
    const fallback = (await sw.request("/app/orders", { mode: "navigate" })) as Response;
    expect(await fallback.text()).toBe(offlineHtml);
    expect(sw.writes).toEqual([]);
  });

  it("caches static assets on first use and serves them from cache afterwards", async () => {
    const sw = loadServiceWorker(siteNetwork);
    const first = (await sw.request("/_next/static/chunks/a.js")) as Response;
    expect(await first.text()).toBe("body of /_next/static/chunks/a.js");
    expect(sw.writes).toEqual(["/_next/static/chunks/a.js"]);
    sw.fetch.mockClear();
    const second = (await sw.request("/_next/static/chunks/a.js")) as Response;
    expect(await second.text()).toBe("body of /_next/static/chunks/a.js");
    expect(sw.fetch).not.toHaveBeenCalled();
  });

  it("leaves API and token-link requests to the browser", async () => {
    const sw = loadServiceWorker(siteNetwork);
    expect(await sw.request("/api/orders")).toBe("bypass");
    expect(await sw.request("/invoice/t0k3n")).toBe("bypass");
    expect(sw.writes).toEqual([]);
  });
});
