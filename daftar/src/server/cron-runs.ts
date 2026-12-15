import "server-only";
import { withSystem } from "@/server/db";

/** Runs a scheduled job and records start, end and outcome in app.cron_runs (shown on /admin/health). */
export async function recordCronRun<T extends object>(job: string, fn: () => Promise<T>): Promise<T> {
  const [run] = await withSystem((tx) => tx<{ id: number }[]>`insert into app.cron_runs (job) values (${job}) returning id`);
  try {
    const result = await fn();
    await withSystem((tx) => tx`update app.cron_runs set finished_at = now(), status = 'ok', result = ${tx.json(result as never)} where id = ${run!.id}`);
    return result;
  } catch (error) {
    await withSystem((tx) => tx`update app.cron_runs set finished_at = now(), status = 'failed',
      error = ${String((error as Error).message ?? error).slice(0, 500)} where id = ${run!.id}`).catch(() => undefined);
    throw error;
  }
}
