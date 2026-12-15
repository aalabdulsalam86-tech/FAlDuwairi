import "server-only";
import { createHash, randomBytes } from "node:crypto";
import type { Tx } from "@/server/db";
import type { BusinessContext } from "@/server/context";
import { todayInZone } from "@/lib/finance/period";

export async function audit(
  tx: Tx,
  ctx: Pick<BusinessContext, "userId"> & { business: { id: string } },
  action: string,
  entityType: string | null,
  entityId: string | null,
  data?: Record<string, unknown>,
): Promise<void> {
  await tx`insert into app.audit_logs (business_id, actor_id, action, entity_type, entity_id, data)
    values (${ctx.business.id}, ${ctx.userId}, ${action}, ${entityType}, ${entityId}, ${data ? tx.json(data as never) : null})`;
}

export function businessToday(ctx: BusinessContext): string {
  return todayInZone(ctx.business.timezone);
}

export function businessMonth(ctx: BusinessContext): string {
  return businessToday(ctx).slice(0, 7);
}

/** 256-bit random token for public links; only its SHA-256 hash is stored. */
export function newPublicToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token) };
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export interface Page<T> {
  rows: T[];
  total: number;
  page: number;
  pageSize: number;
  pages: number;
}

export function pageParams(page: unknown, pageSize = 25): { page: number; limit: number; offset: number } {
  const p = Math.max(1, Math.min(10_000, Number.parseInt(String(page ?? "1"), 10) || 1));
  return { page: p, limit: pageSize, offset: (p - 1) * pageSize };
}

export function toPage<T>(rows: T[], total: number, page: number, pageSize: number): Page<T> {
  return { rows, total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) };
}

/** Escape LIKE wildcards in user search text. */
export function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => "\\" + c)}%`;
}
