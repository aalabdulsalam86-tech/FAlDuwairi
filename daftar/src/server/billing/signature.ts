import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Webhook signatures for the sandbox provider (and for any delivery we sign ourselves).
 * Header format: `t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">`.
 * The timestamp is part of the signed content, so a captured delivery cannot be replayed after the tolerance.
 */
export const SIGNATURE_HEADER = "x-daftar-signature";
export const SIGNATURE_TOLERANCE_SECONDS = 300;

export function computeSignature(secret: string, timestamp: number, rawBody: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${rawBody}`, "utf8").digest("hex");
}

export function signatureHeader(secret: string, rawBody: string, now: Date = new Date()): string {
  const t = Math.floor(now.getTime() / 1000);
  return `t=${t},v1=${computeSignature(secret, t, rawBody)}`;
}

export type SignatureCheck = "ok" | "missing" | "malformed" | "expired" | "mismatch";

export function verifySignature(
  secret: string,
  rawBody: string,
  header: string | null | undefined,
  now: Date = new Date(),
  toleranceSeconds: number = SIGNATURE_TOLERANCE_SECONDS,
): SignatureCheck {
  if (!header) return "missing";
  let t: number | null = null;
  const candidates: string[] = [];
  for (const part of header.split(",")) {
    const [k, v] = part.trim().split("=", 2);
    if (k === "t" && v && /^\d{1,12}$/.test(v)) t = Number(v);
    else if (k === "v1" && v && /^[0-9a-f]{64}$/i.test(v)) candidates.push(v.toLowerCase());
  }
  if (t === null || candidates.length === 0) return "malformed";
  if (Math.abs(Math.floor(now.getTime() / 1000) - t) > toleranceSeconds) return "expired";
  const expected = Buffer.from(computeSignature(secret, t, rawBody), "hex");
  // Compare every candidate in constant time (lengths are equal: both are 32-byte digests).
  let matched = false;
  for (const c of candidates) {
    const given = Buffer.from(c, "hex");
    if (given.length === expected.length && timingSafeEqual(given, expected)) matched = true;
  }
  return matched ? "ok" : "mismatch";
}

/** Constant-time comparison of two secrets of any length (for Bearer tokens). */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHmac("sha256", "daftar-compare").update(a).digest();
  const hb = createHmac("sha256", "daftar-compare").update(b).digest();
  return timingSafeEqual(ha, hb) && a.length === b.length;
}
