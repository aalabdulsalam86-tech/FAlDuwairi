import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import ar from "@messages/ar";
import { AREA_CLIENT_MESSAGES, APP_EXCLUDED_MESSAGES, BASE_CLIENT_MESSAGES } from "@/i18n/client-namespaces";

// Each area of the site sends only some message namespaces to the browser (src/i18n/client-messages.tsx).
// A component that calls useTranslations() with a namespace its area does not send shows raw keys in production,
// so follow every area's imports and check the namespaces they use.

const SRC = path.resolve(__dirname, "../../src");
const APP_DIR = path.join(SRC, "app");

const AREAS: Record<string, { dirs: string[]; allowed: readonly string[] }> = {
  auth: { dirs: ["(auth)"], allowed: AREA_CLIENT_MESSAGES.auth },
  onboarding: { dirs: ["onboarding"], allowed: AREA_CLIENT_MESSAGES.onboarding },
  invite: { dirs: ["invite"], allowed: AREA_CLIENT_MESSAGES.invite },
  billing: { dirs: ["billing"], allowed: AREA_CLIENT_MESSAGES.billing },
  admin: { dirs: ["admin"], allowed: AREA_CLIENT_MESSAGES.admin },
};
const AREA_DIRS = new Set(["app", ...Object.values(AREAS).flatMap((a) => a.dirs)]);

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : /\.(ts|tsx)$/.test(name) ? [full] : [];
  });
}

function resolveImport(from: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = path.join(SRC, spec.slice(2));
  else if (spec.startsWith(".")) base = path.resolve(path.dirname(from), spec);
  else return null;
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts"), path.join(base, "index.tsx")]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

/** Every source file reachable from the entry files through static and dynamic imports. */
function closure(entries: string[]): string[] {
  const seen = new Set<string>();
  const queue = [...entries];
  while (queue.length) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const code = readFileSync(file, "utf8");
    for (const m of code.matchAll(/(?:from\s+|import\s*\(\s*|import\s+)["']([^"']+)["']/g)) {
      const target = resolveImport(file, m[1]!);
      if (target && !seen.has(target)) queue.push(target);
    }
  }
  return [...seen];
}

function namespacesUsed(file: string): string[] {
  const code = readFileSync(file, "utf8");
  return [...code.matchAll(/useTranslations\(\s*([^)]*)\)/g)].map((m) => m[1]!.trim());
}

/** A namespace is available when it, or a parent of it, is sent; a parent of a sent sub-tree is partly available. */
function available(used: string, allowed: readonly string[]): boolean {
  return allowed.some((a) => used === a || used.startsWith(`${a}.`) || a.startsWith(`${used}.`));
}

function problems(entries: string[], allowed: readonly string[]): string[] {
  const out: string[] = [];
  for (const file of closure(entries)) {
    for (const arg of namespacesUsed(file)) {
      const literal = /^["']([^"']+)["']$/.exec(arg)?.[1];
      const where = path.relative(SRC, file);
      if (!literal) out.push(`${where}: useTranslations(${arg}) needs a literal namespace outside /app`);
      else if (!available(literal, allowed)) out.push(`${where}: "${literal}" is not sent to this area`);
    }
  }
  return out;
}

describe("client message namespaces per area", () => {
  it("lists only namespaces and sub-trees that exist", () => {
    const paths = [...BASE_CLIENT_MESSAGES, ...Object.values(AREA_CLIENT_MESSAGES).flat(), ...APP_EXCLUDED_MESSAGES];
    for (const p of paths) {
      const value = p.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], ar);
      expect(value, p).toBeTypeOf("object");
    }
  });

  for (const [name, area] of Object.entries(AREAS)) {
    it(`${name}: components only use namespaces the area sends`, () => {
      const entries = area.dirs.flatMap((d) => walk(path.join(APP_DIR, d)));
      expect(entries.length).toBeGreaterThan(0);
      expect(problems(entries, [...BASE_CLIENT_MESSAGES, ...area.allowed])).toEqual([]);
    });
  }

  it("public pages, marketing and root files only use the base namespaces", () => {
    const entries = readdirSync(APP_DIR).flatMap((name) => {
      const full = path.join(APP_DIR, name);
      if (statSync(full).isDirectory()) return AREA_DIRS.has(name) ? [] : walk(full);
      return /\.(ts|tsx)$/.test(name) ? [full] : [];
    });
    expect(problems(entries, BASE_CLIENT_MESSAGES)).toEqual([]);
  });

  it("the import scan sees cross-area imports (onboarding uses the sign-in flow helpers)", () => {
    const files = closure(walk(path.join(APP_DIR, "onboarding"))).map((f) => path.relative(SRC, f));
    expect(files).toContain(path.join("app", "(auth)", "_components", "flow-text.ts"));
  });
});
