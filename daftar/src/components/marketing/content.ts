import "server-only";
import { getMessages } from "next-intl/server";

/**
 * The landing namespace as plain data, for list-shaped content (FAQ, feature points, legal sections)
 * that t() can't return. Single strings still go through getTranslations() so ICU arguments work.
 */
export async function landingContent() {
  return (await getMessages()).landing;
}

export type LandingContent = Awaited<ReturnType<typeof landingContent>>;

export interface LegalSection {
  title: string;
  body?: readonly string[];
  list?: readonly string[];
  after?: readonly string[];
}

export interface QA {
  q: string;
  a: string;
}
