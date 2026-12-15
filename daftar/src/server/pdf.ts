import "server-only";
import { env } from "@/server/env";

/**
 * HTML → PDF with headless Chromium (correct Arabic shaping and RTL come from the browser engine).
 * Locally: PDF_CHROMIUM_PATH points at a Chromium binary. On Vercel/AWS Lambda: @sparticuz/chromium.
 * The HTML must be self-contained (inline CSS, data: images); external requests are blocked.
 */
export async function htmlToPdf(
  html: string,
  opts: { format?: "A4" | "A5"; landscape?: boolean; margin?: string } = {},
): Promise<Uint8Array> {
  const { chromium } = await import("playwright-core");
  let executablePath = env().PDF_CHROMIUM_PATH;
  let args: string[] = ["--no-sandbox", "--disable-dev-shm-usage"];
  if (!executablePath) {
    const sparticuz = (await import("@sparticuz/chromium")).default;
    executablePath = await sparticuz.executablePath();
    args = sparticuz.args;
  }
  const browser = await chromium.launch({ executablePath, args, headless: true });
  try {
    const context = await browser.newContext({ javaScriptEnabled: false });
    // Block all network access: documents are rendered from the given HTML only.
    await context.route("**/*", (route) => (route.request().url().startsWith("data:") ? route.continue() : route.abort()));
    const page = await context.newPage();
    await page.setContent(html, { waitUntil: "load", timeout: 15_000 });
    const margin = opts.margin ?? "12mm";
    const pdf = await page.pdf({
      format: opts.format ?? "A4",
      landscape: opts.landscape ?? false,
      printBackground: true,
      margin: { top: margin, bottom: margin, left: margin, right: margin },
    });
    return new Uint8Array(pdf);
  } finally {
    await browser.close();
  }
}
