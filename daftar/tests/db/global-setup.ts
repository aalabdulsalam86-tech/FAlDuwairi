import postgres from "postgres";
import { loadEnv } from "./load-env";

/** Database tests need the local Supabase stack (npm run db:start) with all migrations applied. */
export default async function setup() {
  loadEnv();
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set (copy .env.example to .env.local)");
  if (!/@(127\.0\.0\.1|localhost|db|postgres)(:\d+)?\//.test(url) && process.env.ALLOW_REMOTE_DB_TESTS !== "true") {
    throw new Error("Refusing to run database tests against a non-local DATABASE_URL");
  }
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    const [row] = await sql<{ n: number }[]>`select count(*)::int as n from information_schema.tables where table_schema = 'app'`;
    if (!row || row.n < 40) throw new Error("The app schema is missing tables: run `npx supabase db reset` or `npx supabase migration up`");
  } finally {
    await sql.end();
  }
}
