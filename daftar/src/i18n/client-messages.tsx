import "server-only";
import type { AbstractIntlMessages } from "next-intl";
import { NextIntlClientProvider } from "next-intl";
import { getMessages } from "next-intl/server";

import { AREA_CLIENT_MESSAGES, BASE_CLIENT_MESSAGES } from "./client-namespaces";

export { APP_EXCLUDED_MESSAGES } from "./client-namespaces";

type Tree = { [key: string]: unknown };

const isTree = (v: unknown): v is Tree => typeof v === "object" && v !== null && !Array.isArray(v);

function copyPath(from: Tree, to: Tree, path: string): void {
  const parts = path.split(".");
  let src: unknown = from;
  for (const part of parts) src = isTree(src) ? src[part] : undefined;
  if (src === undefined) throw new Error(`Unknown message path "${path}"`);
  let dst = to;
  for (const part of parts.slice(0, -1)) {
    if (!isTree(dst[part])) dst[part] = {};
    dst = dst[part] as Tree;
  }
  dst[parts[parts.length - 1]!] = src;
}

/** Picks namespaces or sub-trees ("settings.fieldErrors") from the current locale's messages. */
export async function pickClientMessages(paths: readonly string[]): Promise<AbstractIntlMessages> {
  const all = (await getMessages()) as unknown as Tree;
  const out: Tree = {};
  for (const path of [...BASE_CLIENT_MESSAGES, ...paths]) copyPath(all, out, path);
  return out as AbstractIntlMessages;
}

/** All namespaces except the ones given (for the signed-in app, whose client components use most of them). */
export async function allClientMessagesExcept(excluded: readonly string[]): Promise<AbstractIntlMessages> {
  const all = (await getMessages()) as unknown as Tree;
  return Object.fromEntries(Object.entries(all).filter(([ns]) => !excluded.includes(ns))) as AbstractIntlMessages;
}

/**
 * Sends the given messages to client components below it. A nested provider replaces its parent's messages,
 * so each area lists everything its client components use (the base set is always included).
 */
export async function ClientMessages({ area, children }: { area: keyof typeof AREA_CLIENT_MESSAGES; children: React.ReactNode }) {
  return <NextIntlClientProvider messages={await pickClientMessages(AREA_CLIENT_MESSAGES[area])}>{children}</NextIntlClientProvider>;
}
