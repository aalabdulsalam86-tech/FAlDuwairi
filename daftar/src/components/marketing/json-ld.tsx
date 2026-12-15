import { jsonLdString } from "./structured-data";

/** Inline JSON-LD data block (not executed, so the CSP nonce isn't needed). */
export function JsonLd({ data }: { data: unknown }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(data) }} />;
}
