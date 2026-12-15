import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * Fonts embedded into document HTML as base64 @font-face, because serverless Chromium ships without
 * Arabic fonts (Arabic would otherwise render as boxes or unshaped letters).
 * IBM Plex Sans Arabic and Inter, both SIL Open Font License 1.1 (licences next to the files).
 * Files are Google Fonts' woff2 subsets: Arabic + Latin for Plex, Latin (variable weight) for Inter.
 */

const ARABIC_RANGE =
  "U+0600-06FF, U+0750-077F, U+0870-0891, U+0897-08E1, U+08E3-08FF, U+200C-200E, U+2010-2011, U+204F, U+2E41, U+FB50-FDFF, U+FE70-FE74, U+FE76-FEFC";
const LATIN_RANGE =
  "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD";

let cached: string | null = null;

function read(file: string): string {
  return readFileSync(file).toString("base64");
}

/** CSS with the @font-face rules ("DocArabic", "DocLatin"). Read once per server instance. */
export function documentFontCss(): string {
  if (cached !== null) return cached;
  // Literal paths so output file tracing can find the files.
  const plex400Ar = read(path.join(process.cwd(), "src/server/documents/fonts/IBMPlexSansArabic-400-arabic.woff2"));
  const plex400La = read(path.join(process.cwd(), "src/server/documents/fonts/IBMPlexSansArabic-400-latin.woff2"));
  const plex700Ar = read(path.join(process.cwd(), "src/server/documents/fonts/IBMPlexSansArabic-700-arabic.woff2"));
  const plex700La = read(path.join(process.cwd(), "src/server/documents/fonts/IBMPlexSansArabic-700-latin.woff2"));
  const inter = read(path.join(process.cwd(), "src/server/documents/fonts/Inter-latin-variable.woff2"));
  const face = (family: string, data: string, weight: string, range: string) =>
    `@font-face { font-family: "${family}"; src: url(data:font/woff2;base64,${data}) format("woff2"); font-weight: ${weight}; font-style: normal; font-display: block; unicode-range: ${range}; }`;
  cached = [
    face("DocArabic", plex400Ar, "400", ARABIC_RANGE),
    face("DocArabic", plex400La, "400", LATIN_RANGE),
    face("DocArabic", plex700Ar, "700", ARABIC_RANGE),
    face("DocArabic", plex700La, "700", LATIN_RANGE),
    face("DocLatin", inter, "100 900", LATIN_RANGE),
  ].join("\n");
  return cached;
}
