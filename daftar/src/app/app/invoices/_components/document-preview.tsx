"use client";

import { useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

/** Print only the document: a copy is portalled to <body> and every other body child is hidden in print. */
const PRINT_CSS = `
.ddoc-print-root { display: none; }
.ddoc-paper { background: #fff; border-radius: 12px; border: 1px solid #e3e9e6; box-shadow: 0 1px 3px rgb(23 37 32 / 0.06); overflow: hidden; }
@media print {
  @page { size: A4; margin: 12mm; }
  html, body { background: #fff !important; }
  body > *:not(.ddoc-print-root) { display: none !important; }
  .ddoc-print-root { display: block !important; }
  .ddoc-print-root .ddoc { max-width: none; padding: 0; }
}
`;

const subscribe = () => () => {};

/**
 * Shows a rendered invoice/quotation (HTML built and escaped on the server from the same template as the PDF).
 * Pass the css/html returned by the document renderer.
 */
export function DocumentPreview({ css, html, label }: { css: string; html: string; label: string }) {
  const mounted = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: css + PRINT_CSS }} />
      <section aria-label={label} className="ddoc-paper print:hidden">
        <div dangerouslySetInnerHTML={{ __html: html }} />
      </section>
      {mounted ? createPortal(<div className="ddoc-print-root" dangerouslySetInnerHTML={{ __html: html }} />, document.body) : null}
    </>
  );
}
