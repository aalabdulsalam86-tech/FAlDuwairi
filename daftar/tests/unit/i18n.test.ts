import { describe, expect, it } from "vitest";
import ar from "@messages/ar";
import en from "@messages/en";

function keys(obj: unknown, prefix = ""): string[] {
  if (typeof obj !== "object" || obj === null) return [prefix];
  return Object.entries(obj).flatMap(([k, v]) => keys(v, prefix ? `${prefix}.${k}` : k));
}

function placeholders(s: string): string[] {
  // Top-level ICU arguments only ({name}, {count, plural, ...}).
  const out = new Set<string>();
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "{") {
      if (depth === 0) {
        const m = /^\{\s*([a-zA-Z0-9_]+)/.exec(s.slice(i));
        if (m?.[1]) out.add(m[1]);
      }
      depth++;
    } else if (s[i] === "}") depth--;
  }
  return [...out].sort();
}

function get(obj: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], obj);
}

describe("translations", () => {
  const arKeys = keys(ar).sort();
  const enKeys = keys(en).sort();
  it("Arabic and English have the same keys", () => {
    expect(arKeys.filter((k) => !enKeys.includes(k))).toEqual([]);
    expect(enKeys.filter((k) => !arKeys.includes(k))).toEqual([]);
  });
  it("use the same placeholders", () => {
    const mismatched = arKeys.filter((k) => {
      const a = get(ar, k);
      const e = get(en, k);
      return typeof a === "string" && typeof e === "string" && placeholders(a).join() !== placeholders(e).join();
    });
    expect(mismatched).toEqual([]);
  });
  it("have no empty strings", () => {
    expect(arKeys.filter((k) => get(ar, k) === "")).toEqual([]);
    expect(enKeys.filter((k) => get(en, k) === "")).toEqual([]);
  });
});
