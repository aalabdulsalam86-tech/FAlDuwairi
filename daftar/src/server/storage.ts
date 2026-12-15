import "server-only";
import { randomUUID } from "node:crypto";
import { env } from "./env";
import { isUuid } from "./db";
import { supabaseAdmin } from "./supabase";

/**
 * Private file storage (Supabase Storage bucket env().STORAGE_BUCKET, never public).
 *
 * Every object lives under `${businessId}/<folder>/<uuid>.<ext>`. Callers check the user's permission
 * first, then use these helpers with the service-role client. Files are shown through short-lived
 * signed URLs only.
 */

/** Signed URLs for display live this long (seconds). */
export const SIGNED_URL_TTL = 10 * 60;

const FOLDER_RE = /^[a-z][a-z0-9_-]{0,39}$/;
const EXT_RE = /^[a-z0-9]{1,8}$/;

function bucket() {
  return supabaseAdmin().storage.from(env().STORAGE_BUCKET);
}

/** New random object path inside a business's own prefix. */
export function newObjectPath(businessId: string, folder: string, ext: string): string {
  if (!isUuid(businessId)) throw new Error("invalid business id");
  if (!FOLDER_RE.test(folder) || !EXT_RE.test(ext)) throw new Error("invalid storage path");
  return `${businessId}/${folder}/${randomUUID()}.${ext}`;
}

/** True when a stored path is inside the business's prefix (defence against paths from elsewhere). */
export function belongsToBusiness(path: string | null | undefined, businessId: string): path is string {
  return typeof path === "string" && path.startsWith(`${businessId}/`) && !path.includes("..") && !path.includes("//");
}

export async function uploadObject(path: string, bytes: Uint8Array, contentType: string): Promise<void> {
  const { error } = await bucket().upload(path, bytes, { contentType, upsert: false, cacheControl: "3600" });
  if (error) throw new Error(`storage upload failed: ${error.message}`);
}

/** Copies an object to a new path in the same bucket. Returns false when the copy failed. */
export async function copyObject(from: string, to: string): Promise<boolean> {
  const { error } = await bucket().copy(from, to);
  if (error) console.error("[daftar] storage copy failed", error.message);
  return !error;
}

/** Best-effort removal (a leftover object is harmless; a failed request must not break the user's action). */
export async function removeObjects(paths: (string | null | undefined)[]): Promise<void> {
  const list = paths.filter((p): p is string => typeof p === "string" && p.length > 0);
  if (list.length === 0) return;
  const { error } = await bucket().remove(list);
  if (error) console.error("[daftar] storage remove failed", error.message);
}

/** One short-lived download URL, or null when the object is missing or storage is not reachable. */
export async function signedUrl(path: string | null | undefined, ttlSeconds = SIGNED_URL_TTL): Promise<string | null> {
  if (!path) return null;
  return (await signedUrls([path], ttlSeconds)).get(path) ?? null;
}

/** Short-lived download URLs for many objects in one request. Missing objects are left out. */
export async function signedUrls(paths: (string | null | undefined)[], ttlSeconds = SIGNED_URL_TTL): Promise<Map<string, string>> {
  const unique = [...new Set(paths.filter((p): p is string => typeof p === "string" && p.length > 0))];
  const out = new Map<string, string>();
  if (unique.length === 0) return out;
  try {
    const { data, error } = await bucket().createSignedUrls(unique, ttlSeconds);
    if (error) throw error;
    for (const row of data ?? []) {
      if (row.path && row.signedUrl && !row.error) out.set(row.path, row.signedUrl);
    }
  } catch (error) {
    // Images are decoration: the page still works without them.
    console.error("[daftar] signed urls failed", error instanceof Error ? error.message : error);
  }
  return out;
}

/**
 * Signed upload URL for a direct browser upload to `path` (valid for 2 hours, single use).
 * Only hand it out after the permission check, and validate the object (size, magic bytes) before
 * linking it to a record.
 */
export async function signedUploadUrl(path: string): Promise<{ signedUrl: string; token: string; path: string }> {
  const { data, error } = await bucket().createSignedUploadUrl(path);
  if (error || !data) throw new Error(`storage signed upload failed: ${error?.message ?? "no data"}`);
  return { signedUrl: data.signedUrl, token: data.token, path: data.path };
}

/** Downloads an object's bytes (for server-side checks). Null when it does not exist. */
export async function downloadObject(path: string): Promise<Uint8Array | null> {
  const { data, error } = await bucket().download(path);
  if (error || !data) return null;
  return new Uint8Array(await data.arrayBuffer());
}
