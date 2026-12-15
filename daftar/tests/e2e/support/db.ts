import postgres from "postgres";
import { e2eEnv } from "./env";

let client: postgres.Sql | null = null;

/** Plain postgres.js client for seeding and assertions (runs as the database owner, RLS bypassed). */
export function db(): postgres.Sql {
  client ??= postgres(e2eEnv.databaseUrl, {
    max: 2,
    prepare: false,
    transform: { column: { from: postgres.toCamel } },
    types: { bigint: { to: 20, from: [20], parse: (v: string) => Number(v), serialize: (v: number) => String(v) } },
  });
  return client;
}

export async function closeDb(): Promise<void> {
  await client?.end({ timeout: 5 });
  client = null;
}

/** Runs a statement as the signed-in user would (role app_user + app.user_id), so RLS and plan checks apply. */
export async function asUser<T>(userId: string, fn: (tx: postgres.TransactionSql) => Promise<T>): Promise<T> {
  return (await db().begin(async (tx) => {
    await tx`set local role app_user`;
    await tx`select set_config('app.user_id', ${userId}, true)`;
    return fn(tx);
  })) as T;
}
