import arInvoices from "@messages/ar/invoices.json";
import enInvoices from "@messages/en/invoices.json";
import { currencyInfo, formatMoney } from "@/lib/money";
import { formatDate } from "@/lib/format";
import type { DocAmounts, DocBusiness, DocItem, DocLanguage, DocParty, InvoiceSnapshot, QuotationDocument, RenderedDocument } from "./types";

/**
 * HTML templates for invoices and quotations. One template serves the app preview, the public page,
 * printing and the PDF, so they always match. Every user-provided value goes through escapeHtml();
 * labels come from messages/{ar,en}/invoices.json ("document").
 */

type LabelKey = keyof typeof arInvoices.document;

export function escapeHtml(value: string | number | null | undefined): string {
  return String(value ?? "").replace(/[&<>"']/g, (c) =>
    c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : c === '"' ? "&quot;" : "&#39;",
  );
}

/** Text language of a document: bilingual documents read right to left with Arabic first. */
export function docTextLang(lang: DocLanguage): "ar" | "en" {
  return lang === "en" ? "en" : "ar";
}

function label(lang: DocLanguage, key: LabelKey): string {
  const ar = escapeHtml(arInvoices.document[key]);
  const en = escapeHtml(enInvoices.document[key]);
  if (lang === "ar") return ar;
  if (lang === "en") return en;
  // The block keeps the document's alignment; the inner isolate keeps English punctuation in place.
  return `${ar}<span class="ddoc-alt" lang="en"><span dir="ltr">${en}</span></span>`;
}

function labelInline(lang: DocLanguage, key: LabelKey): string {
  if (lang !== "bilingual") return label(lang, key);
  return `${escapeHtml(arInvoices.document[key])} · <span lang="en" dir="ltr">${escapeHtml(enInvoices.document[key])}</span>`;
}

/**
 * Money with Latin digits (formatMoney). In Arabic the number sits in its own LTR isolate so a minus sign
 * stays in front of the digits inside right-to-left text.
 */
export function docMoney(minor: number, currency: string, lang: DocLanguage): string {
  if (docTextLang(lang) === "en") return `<span class="num">${escapeHtml(formatMoney(minor, currency, { locale: "en" }))}</span>`;
  const amount = formatMoney(minor, currency, { locale: "ar", symbol: false });
  return `<span class="num"><span dir="ltr">${escapeHtml(amount)}</span> ${escapeHtml(currencyInfo(currency).symbolAr)}</span>`;
}

/** Dates with Latin digits; bilingual documents use a neutral numeric date. */
export function docDate(iso: string, lang: DocLanguage): string {
  if (lang === "bilingual") {
    const [y, m, d] = iso.slice(0, 10).split("-");
    return `<span class="num">${escapeHtml(`${d}/${m}/${y}`)}</span>`;
  }
  const text = escapeHtml(formatDate(iso, lang, { style: "medium" }));
  return lang === "en" ? `<span class="num">${text}</span>` : text;
}

function kv(labelHtml: string, valueHtml: string, cls = ""): string {
  return `<div class="ddoc-kv${cls ? ` ${cls}` : ""}"><span class="ddoc-k">${labelHtml}</span><span class="ddoc-v">${valueHtml}</span></div>`;
}

/** User-entered text, isolated so Arabic in an English document (and the reverse) keeps its punctuation in place. */
function userText(text: string | number): string {
  return `<bdi>${escapeHtml(text)}</bdi>`;
}

function multiline(text: string): string {
  return `<bdi>${escapeHtml(text).replace(/\r?\n/g, "<br>")}</bdi>`;
}

function header(business: DocBusiness, logoSrc: string | null, kindHtml: string, number: string, stampHtml: string): string {
  const meta = [
    business.phone ? `<span class="num" dir="ltr">${escapeHtml(business.phone)}</span>` : "",
    business.instagram ? `<span class="num" dir="ltr">@${escapeHtml(business.instagram.replace(/^@/, ""))}</span>` : "",
    business.address ? userText(business.address) : "",
  ].filter(Boolean);
  return `<header class="ddoc-head">
  <div class="ddoc-brand">
    ${logoSrc ? `<img class="ddoc-logo" src="${escapeHtml(logoSrc)}" alt="">` : ""}
    <div class="ddoc-brand-text">
      <div class="ddoc-bname">${userText(business.name)}</div>
      ${meta.length ? `<div class="ddoc-bmeta">${meta.join('<span aria-hidden="true"> · </span>')}</div>` : ""}
    </div>
  </div>
  <div class="ddoc-title">
    <div class="ddoc-kind">${kindHtml}</div>
    <div class="ddoc-number"><span class="num" dir="ltr">${escapeHtml(number)}</span></div>
    ${stampHtml}
  </div>
</header>`;
}

function partyBox(lang: DocLanguage, titleKey: LabelKey, party: DocParty): string {
  if (!party.name && !party.phone) return "";
  const address = lang === "en" ? (party.addressEn ?? party.addressAr) : (party.addressAr ?? party.addressEn);
  return `<div class="ddoc-box">
    <h3>${labelInline(lang, titleKey)}</h3>
    ${party.name ? `<div class="ddoc-party">${userText(party.name)}</div>` : ""}
    ${party.phone ? `<div><span class="num" dir="ltr">${escapeHtml(party.phone)}</span></div>` : ""}
    ${address ? `<div class="ddoc-muted">${userText(address)}</div>` : ""}
  </div>`;
}

function itemsTable(lang: DocLanguage, items: DocItem[], currency: string): string {
  const rows = items
    .map(
      (it, i) => `<tr>
      <td class="c-no num">${i + 1}</td>
      <td class="c-item"><div>${userText(it.name)}</div>${it.options ? `<div class="ddoc-opt">${userText(it.options)}</div>` : ""}</td>
      <td class="c-num num">${escapeHtml(it.quantity)}</td>
      <td class="c-num">${docMoney(it.unitPriceMinor, currency, lang)}</td>
      <td class="c-num">${docMoney(it.lineTotalMinor, currency, lang)}</td>
    </tr>`,
    )
    .join("");
  return `<div class="ddoc-table-wrap"><table class="ddoc-items">
  <thead><tr>
    <th class="c-no">${label(lang, "lineNo")}</th>
    <th class="c-item">${label(lang, "item")}</th>
    <th class="c-num">${label(lang, "qty")}</th>
    <th class="c-num">${label(lang, "unitPrice")}</th>
    <th class="c-num">${label(lang, "lineTotal")}</th>
  </tr></thead>
  <tbody>${rows}</tbody>
</table></div>`;
}

function amountRows(lang: DocLanguage, a: DocAmounts, currency: string): string {
  const m = (v: number) => docMoney(v, currency, lang);
  return [
    kv(label(lang, "subtotal"), m(a.subtotalMinor)),
    a.discountMinor > 0 ? kv(label(lang, "discount"), m(-a.discountMinor)) : "",
    a.deliveryFeeMinor > 0 ? kv(label(lang, "deliveryFee"), m(a.deliveryFeeMinor)) : "",
    a.taxMinor > 0 ? kv(label(lang, "tax"), m(a.taxMinor)) : "",
    kv(label(lang, "total"), m(a.totalMinor), "ddoc-total"),
  ].join("");
}

function noteBlock(lang: DocLanguage, key: LabelKey, bodyHtml: string): string {
  return `<div class="ddoc-note"><h4>${labelInline(lang, key)}</h4><div>${bodyHtml}</div></div>`;
}

function footer(lang: DocLanguage, footerText: string | null, smallNote: string | null, qrSvg: string | null): string {
  if (!footerText && !smallNote && !qrSvg) return "";
  return `<footer class="ddoc-foot">
  <div class="ddoc-foot-text">
    ${footerText ? `<div>${multiline(footerText)}</div>` : ""}
    ${smallNote ? `<div class="ddoc-small">${smallNote}</div>` : ""}
  </div>
  ${qrSvg ? `<div class="ddoc-qr"><div class="ddoc-small">${labelInline(lang, "scanToView")}</div>${qrSvg}</div>` : ""}
</footer>`;
}

function stamp(lang: DocLanguage, kind: "void" | "paid" | "accepted" | "declined" | "expired"): string {
  const key = ({ void: "stampVoid", paid: "stampPaid", accepted: "stampAccepted", declined: "stampDeclined", expired: "stampExpired" } as const)[kind];
  return `<div class="ddoc-stamp ddoc-stamp--${kind}">${labelInline(lang, key)}</div>`;
}

function wrap(lang: DocLanguage, theme: string, inner: string): string {
  const textLang = docTextLang(lang);
  const dir = textLang === "ar" ? "rtl" : "ltr";
  const safeTheme = theme === "minimal" || theme === "bold" ? theme : "classic";
  return `<article class="ddoc ddoc--${safeTheme}" lang="${textLang}" dir="${dir}">${inner}</article>`;
}

export interface InvoiceRenderOptions {
  voided: boolean;
  /** Live payment state of the order (the snapshot keeps the issue-date figures). */
  paid: boolean;
  qrSvg: string | null;
  logoSrc: string | null;
}

export function renderInvoice(s: InvoiceSnapshot, opts: InvoiceRenderOptions): RenderedDocument {
  const lang = s.language;
  const L = (k: LabelKey) => label(lang, k);
  const m = (v: number) => docMoney(v, s.currency, lang);
  const stampHtml = opts.voided ? stamp(lang, "void") : opts.paid ? stamp(lang, "paid") : "";
  const delivery = s.order.deliveryDate
    ? `${docDate(s.order.deliveryDate, lang)}${s.order.deliverySlot ? ` <span class="num" dir="ltr">${escapeHtml(s.order.deliverySlot)}</span>` : ""}`
    : "";
  const info = [
    kv(L("issueDate"), docDate(s.issueDate, lang)),
    s.dueDate ? kv(L("dueDate"), docDate(s.dueDate, lang)) : "",
    kv(L("orderNumber"), `<span class="num" dir="ltr">${escapeHtml(s.order.number)}</span>`),
    delivery ? kv(L("deliveryDate"), delivery) : "",
  ].join("");
  const p = s.payments;
  const paymentRows = [
    p.paidMinor > 0 ? kv(L("paid"), m(p.paidMinor)) : "",
    p.refundedMinor > 0 ? kv(L("refunded"), m(-p.refundedMinor)) : "",
    p.outstandingMinor !== 0 || p.paidMinor > 0 ? kv(L("outstanding"), m(p.outstandingMinor), "ddoc-due") : "",
  ].join("");
  const notes = [
    s.paymentInstructions ? noteBlock(lang, "paymentInstructions", multiline(s.paymentInstructions)) : "",
    s.paymentLink && !opts.voided && !opts.paid
      ? noteBlock(lang, "paymentLink", `<a class="num" dir="ltr" href="${escapeHtml(s.paymentLink)}">${escapeHtml(s.paymentLink)}</a>`)
      : "",
    s.terms ? noteBlock(lang, "terms", multiline(s.terms)) : "",
  ].join("");
  const inner = `${header(s.business, opts.logoSrc, L("invoice"), s.number, stampHtml)}
<section class="ddoc-meta">
  <div class="ddoc-box"><h3>${labelInline(lang, "details")}</h3>${info}</div>
  ${partyBox(lang, "billTo", s.customer)}
</section>
${itemsTable(lang, s.items, s.currency)}
<section class="ddoc-bottom">
  <div class="ddoc-notes">${notes}</div>
  <div class="ddoc-totals">${amountRows(lang, s.amounts, s.currency)}${paymentRows}</div>
</section>
${footer(lang, s.footer, paymentRows ? labelInline(lang, "asOfIssue") : null, opts.qrSvg)}`;
  return { css: DOC_CSS, html: wrap(lang, s.theme, inner), dir: docTextLang(lang) === "ar" ? "rtl" : "ltr", lang: docTextLang(lang) };
}

export interface QuotationRenderOptions {
  qrSvg: string | null;
  logoSrc: string | null;
}

export function renderQuotation(q: QuotationDocument, opts: QuotationRenderOptions): RenderedDocument {
  const lang = q.language;
  const L = (k: LabelKey) => label(lang, k);
  const stampKind =
    q.status === "accepted" || q.status === "converted" ? "accepted" : q.status === "declined" ? "declined" : q.status === "expired" ? "expired" : null;
  const info = [
    kv(L("quoteDate"), docDate(q.date, lang)),
    q.validUntil ? kv(L("validUntil"), docDate(q.validUntil, lang)) : "",
  ].join("");
  const notes = [q.notes ? noteBlock(lang, "notes", multiline(q.notes)) : "", q.terms ? noteBlock(lang, "terms", multiline(q.terms)) : ""].join("");
  const inner = `${header(q.business, opts.logoSrc, L("quotation"), q.number, stampKind ? stamp(lang, stampKind) : "")}
<section class="ddoc-meta">
  <div class="ddoc-box"><h3>${labelInline(lang, "details")}</h3>${info}</div>
  ${partyBox(lang, "quoteFor", q.customer)}
</section>
${itemsTable(lang, q.items, q.currency)}
<section class="ddoc-bottom">
  <div class="ddoc-notes">${notes}</div>
  <div class="ddoc-totals">${amountRows(lang, q.amounts, q.currency)}</div>
</section>
${footer(lang, q.footer, labelInline(lang, "quoteNote"), opts.qrSvg)}`;
  return { css: DOC_CSS, html: wrap(lang, q.theme, inner), dir: docTextLang(lang) === "ar" ? "rtl" : "ltr", lang: docTextLang(lang) };
}

/** Full standalone HTML for headless Chromium. fontCss embeds the fonts (serverless Chromium has no Arabic fonts). */
export function pdfHtml(doc: RenderedDocument, fontCss: string, title: string): string {
  return `<!doctype html>
<html lang="${doc.lang}" dir="${doc.dir}">
<head>
<meta charset="utf-8">
<title>${escapeHtml(title)}</title>
<style>
${fontCss}
:root { --ddoc-ar: "DocArabic", "DocLatin", sans-serif; --ddoc-latin: "DocLatin", "DocArabic", sans-serif; }
html, body { margin: 0; padding: 0; background: #fff; }
${doc.css}
.ddoc { max-width: none; padding: 0; box-shadow: none; border: 0; border-radius: 0; }
</style>
</head>
<body>${doc.html}</body>
</html>`;
}

/**
 * Document styles, scoped to .ddoc. Explicit colours (the document is paper, also in dark mode).
 * Fonts: --ddoc-ar / --ddoc-latin are set by the PDF wrapper; in the app they fall back to next/font.
 */
export const DOC_CSS = `
.ddoc { --ink: #16231e; --muted: #5d6b66; --line: #dfe6e2; --accent: #145c4a; --accent-soft: #e8f4ef; --on-accent: #ffffff;
  font-family: var(--ddoc-ar, var(--font-plex-arabic), var(--font-inter), system-ui, sans-serif);
  color: var(--ink); background: #fff; font-size: 13px; line-height: 1.6; max-width: 820px; margin: 0 auto; padding: 32px;
  box-sizing: border-box; text-align: start; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.ddoc[lang="en"] { font-family: var(--ddoc-latin, var(--font-inter), var(--font-plex-arabic), system-ui, sans-serif); }
.ddoc *, .ddoc *::before, .ddoc *::after { box-sizing: border-box; }
.ddoc .num { font-family: var(--ddoc-latin, var(--font-inter), var(--font-plex-arabic), system-ui, sans-serif);
  font-variant-numeric: tabular-nums; unicode-bidi: isolate; }
.ddoc a { color: var(--accent); word-break: break-all; }
.ddoc h3, .ddoc h4 { margin: 0; }
.ddoc-alt { display: block; font-size: 0.8em; font-weight: 400; color: var(--muted); font-family: var(--ddoc-latin, var(--font-inter), system-ui, sans-serif); }
.ddoc-muted, .ddoc-small { color: var(--muted); }
.ddoc-small { font-size: 11px; }
.ddoc-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 24px; padding-bottom: 18px; border-bottom: 2px solid var(--accent); }
.ddoc-brand { display: flex; align-items: center; gap: 14px; min-width: 0; }
.ddoc-logo { width: 64px; height: 64px; object-fit: contain; border-radius: 10px; flex-shrink: 0; }
.ddoc-brand-text { min-width: 0; }
.ddoc-bname { font-size: 20px; font-weight: 700; line-height: 1.3; }
.ddoc-bmeta { color: var(--muted); font-size: 12px; margin-top: 2px; }
.ddoc-title { text-align: end; flex-shrink: 0; }
.ddoc-kind { font-size: 24px; font-weight: 700; color: var(--accent); line-height: 1.2; }
.ddoc-kind .ddoc-alt { color: inherit; opacity: 0.75; font-size: 13px; letter-spacing: 0.08em; text-transform: uppercase; }
.ddoc-number { font-size: 14px; font-weight: 700; margin-top: 4px; }
.ddoc-stamp { display: inline-block; margin-top: 8px; padding: 2px 12px; border: 2px solid currentColor; border-radius: 6px; font-weight: 700; font-size: 12px; letter-spacing: 0.04em; }
.ddoc-stamp--void, .ddoc-stamp--declined { color: #b83232; }
.ddoc-stamp--paid, .ddoc-stamp--accepted { color: #16865d; }
.ddoc-stamp--expired { color: #95590a; }
.ddoc-meta { display: grid; grid-template-columns: 1fr 1fr; gap: 16px 32px; margin: 20px 0 16px; }
.ddoc-box h3 { font-size: 11px; font-weight: 700; color: var(--muted); margin-bottom: 6px; }
.ddoc-party { font-weight: 700; font-size: 14px; }
.ddoc-kv { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; padding: 3px 0; }
.ddoc-kv .ddoc-k { color: var(--muted); }
.ddoc-kv .ddoc-v { text-align: end; }
.ddoc-table-wrap { overflow-x: auto; }
.ddoc-items { width: 100%; border-collapse: collapse; }
.ddoc-items thead { display: table-header-group; }
.ddoc-items tr { break-inside: avoid; page-break-inside: avoid; }
.ddoc-items th { background: var(--accent-soft); color: var(--accent); font-size: 11.5px; font-weight: 700; padding: 8px 10px; text-align: start; vertical-align: bottom; }
.ddoc-items th .ddoc-alt { color: inherit; opacity: 0.75; }
.ddoc-items td { padding: 9px 10px; border-bottom: 1px solid var(--line); vertical-align: top; }
.ddoc-items .c-no { width: 32px; color: var(--muted); }
.ddoc-items .c-num { text-align: end; white-space: nowrap; }
.ddoc-opt { color: var(--muted); font-size: 11.5px; }
.ddoc-bottom { display: flex; justify-content: space-between; align-items: flex-start; gap: 28px; margin-top: 16px; break-inside: avoid; page-break-inside: avoid; }
.ddoc-notes { flex: 1; min-width: 0; }
.ddoc-totals { width: 300px; flex-shrink: 0; }
.ddoc-totals .ddoc-kv { padding: 4px 0; }
.ddoc-totals .ddoc-k { color: var(--ink); }
.ddoc-total { border-top: 2px solid var(--ink); margin-top: 4px; padding-top: 8px !important; font-size: 16px; font-weight: 700; }
.ddoc-due { background: var(--accent-soft); border-radius: 8px; padding: 8px 10px !important; font-weight: 700; margin-top: 6px; }
.ddoc-note { margin-bottom: 12px; }
.ddoc-note h4 { font-size: 11px; font-weight: 700; color: var(--muted); margin-bottom: 2px; }
.ddoc-foot { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; margin-top: 28px; padding-top: 14px; border-top: 1px solid var(--line); color: var(--muted); font-size: 12px; break-inside: avoid; page-break-inside: avoid; }
.ddoc-foot-text { min-width: 0; }
.ddoc-qr { display: flex; align-items: center; gap: 10px; flex-shrink: 0; text-align: end; max-width: 240px; }
.ddoc-qr svg { width: 84px; height: 84px; flex-shrink: 0; }

.ddoc--minimal { --accent: #16231e; --accent-soft: transparent; }
.ddoc--minimal .ddoc-head { border-bottom-width: 1px; }
.ddoc--minimal .ddoc-kind { font-weight: 400; letter-spacing: 0.02em; }
.ddoc--minimal .ddoc-items th { border-bottom: 1px solid var(--ink); padding-inline: 0; }
.ddoc--minimal .ddoc-items td { padding-inline: 0; }
.ddoc--minimal .ddoc-items .c-no { padding-inline-end: 8px; }
.ddoc--minimal .ddoc-due { border-top: 1px solid var(--line); border-radius: 0; padding-inline: 0 !important; }

.ddoc--bold .ddoc-head { background: var(--accent); color: var(--on-accent); padding: 20px 22px; border-radius: 12px; border: 0; }
.ddoc--bold .ddoc-bmeta, .ddoc--bold .ddoc-kind { color: var(--on-accent); }
.ddoc--bold .ddoc-logo { background: #fff; padding: 4px; }
.ddoc--bold .ddoc-stamp { background: #fff; }
.ddoc--bold .ddoc-items th { background: var(--accent); color: var(--on-accent); }
.ddoc--bold .ddoc-total { border-top: 0; background: var(--accent); color: var(--on-accent); border-radius: 8px; padding: 10px 12px !important; }
.ddoc--bold .ddoc-total .ddoc-k, .ddoc--bold .ddoc-total .ddoc-alt { color: var(--on-accent); }

@media screen and (max-width: 640px) {
  .ddoc { padding: 18px 14px; font-size: 12.5px; }
  .ddoc-head { flex-direction: column; gap: 12px; }
  .ddoc-title { text-align: start; }
  .ddoc-meta { grid-template-columns: 1fr; }
  .ddoc-bottom { flex-direction: column-reverse; }
  .ddoc-totals { width: 100%; }
  .ddoc-items th, .ddoc-items td { padding: 8px 6px; }
  .ddoc-foot { flex-direction: column; align-items: stretch; }
  .ddoc-qr { max-width: none; }
}
`;
