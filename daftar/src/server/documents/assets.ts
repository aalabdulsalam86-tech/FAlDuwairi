import "server-only";
import QRCode from "qrcode";
import { belongsToBusiness, downloadObject } from "@/server/storage";

/** QR code of a public link as an inline SVG (no external request; works in the PDF too). */
export async function qrSvg(url: string | null): Promise<string | null> {
  if (!url) return null;
  try {
    return await QRCode.toString(url, { type: "svg", margin: 0, errorCorrectionLevel: "M", color: { dark: "#16231eff", light: "#ffffffff" } });
  } catch {
    return null;
  }
}

const MAX_LOGO_BYTES = 600_000;

function imageMime(bytes: Uint8Array): string | null {
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45) {
    return "image/webp";
  }
  return null;
}

/**
 * The business logo as a data: URL (documents are self-contained: the PDF renderer blocks network access).
 * Best effort: a missing file, an unsupported format or unconfigured storage just leaves the logo out.
 */
export async function logoDataUrl(businessId: string, path: string | null): Promise<string | null> {
  if (!path || !belongsToBusiness(path, businessId)) return null;
  try {
    const bytes = await downloadObject(path);
    if (!bytes || bytes.length === 0 || bytes.length > MAX_LOGO_BYTES) return null;
    const mime = imageMime(bytes);
    return mime ? `data:${mime};base64,${Buffer.from(bytes).toString("base64")}` : null;
  } catch {
    return null;
  }
}
