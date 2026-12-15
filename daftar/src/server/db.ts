import "server-only";
import postgres from "postgres";
import { env } from "./env";

/**
 * Database access.
 *
 * withUser():   every user request. Runs in a transaction as role app_user with app.user_id set,
 *               so Row Level Security applies to every statement (defence in depth on top of the
 *               permission checks in services).
 * withSystem(): trusted server-only work (cron jobs, webhooks, public link pages after token check,
 *               platform admin aggregates). Runs as the owner; RLS does not apply. Never pass
 *               client-controlled identifiers into it without validating them first.
 */

export type Sql = postgres.Sql<Record<string, unknown>>;
export type Tx = postgres.TransactionSql<Record<string, unknown>>;

const globalForDb = globalThis as unknown as { __daftarSql?: Sql };

function toSafeNumber(value: string): number {
  const n = Number(value);
  if (!Number.isSafeInteger(n)) throw new RangeError(`Integer out of safe range: ${value}`);
  return n;
}

export function sql(): Sql {
  if (!globalForDb.__daftarSql) {
    globalForDb.__daftarSql = postgres(env().DATABASE_URL, {
      max: Number(process.env.DATABASE_POOL_MAX ?? 5),
      idle_timeout: 20,
      connect_timeout: 10,
      prepare: false, // compatible with transaction-mode poolers (Supabase Supavisor :6543)
      transform: { column: { from: postgres.toCamel } },
      types: {
        bigint: { to: 20, from: [20], serialize: (v: number) => String(v), parse: toSafeNumber },
        date: { to: 1082, from: [1082], serialize: (v: string) => v, parse: (v: string) => v },
      },
      onnotice: () => {},
    }) as unknown as Sql;
  }
  return globalForDb.__daftarSql;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

export async function withUser<T>(userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  if (!isUuid(userId)) throw new Error("withUser requires a user id");
  return (await sql().begin(async (tx) => {
    await tx.unsafe("set local role app_user");
    await tx`select set_config('app.user_id', ${userId}, true)`;
    return fn(tx);
  })) as T;
}

export async function withSystem<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return (await sql().begin(async (tx) => fn(tx))) as T;
}

/** Postgres error helpers. */
export function pgCode(error: unknown): string | undefined {
  return typeof error === "object" && error !== null && "code" in error ? String((error as { code: unknown }).code) : undefined;
}

export function pgConstraint(error: unknown): string | undefined {
  if (typeof error === "object" && error !== null && "constraint_name" in error) {
    return String((error as { constraint_name: unknown }).constraint_name);
  }
  return undefined;
}

export function pgMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
