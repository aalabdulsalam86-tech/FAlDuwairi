import "server-only";
import { withSystem } from "@/server/db";
import { env } from "@/server/env";
import { removeObjects } from "@/server/storage";

/** Days a deleted business is kept (restorable by support) before it is purged for good. */
export const BUSINESS_RETENTION_DAYS = 30;
const BATCH = 25;

export interface RetentionResult {
  purgedBusinesses: number;
  removedFiles: number;
}

/**
 * Purges businesses whose owner deleted them (or their account) more than BUSINESS_RETENTION_DAYS ago:
 * their stored files, then every row (cascade). Ledgers are append-only, so the delete runs with
 * app.allow_purge on, inside a transaction that touches only that one business. Idempotent; recorded in cron_runs.
 * Subscription expiry never sets deleted_at, so unpaid businesses are never purged.
 */
export async function runRetention(now: Date = new Date()): Promise<RetentionResult> {
  const [run] = await withSystem((tx) => tx<{ id: number }[]>`insert into app.cron_runs (job) values ('retention') returning id`);
  try {
    const due = await withSystem((tx) => tx<{ id: string }[]>`
      select id from app.businesses
      where deleted_at is not null and not is_demo
        and deleted_at < ${now}::timestamptz - make_interval(days => ${BUSINESS_RETENTION_DAYS})
      order by deleted_at
      limit ${BATCH}`);
    let removedFiles = 0;
    for (const business of due) {
      const objects = await withSystem((tx) => tx<{ name: string }[]>`
        select name from storage.objects where bucket_id = ${env().STORAGE_BUCKET} and name like ${`${business.id}/%`}`);
      for (let i = 0; i < objects.length; i += 500) {
        await removeObjects(objects.slice(i, i + 500).map((o) => o.name));
      }
      removedFiles += objects.length;
      await withSystem(async (tx) => {
        await tx`select set_config('app.allow_purge', 'on', true)`;
        await tx`update app.profiles set last_business_id = null where last_business_id = ${business.id}`;
        const deleted = await tx`delete from app.businesses where id = ${business.id} and deleted_at is not null`;
        if (deleted.count > 0) {
          await tx`insert into app.audit_logs (business_id, actor_id, action, entity_type, entity_id, data)
            values (null, null, 'business.purged', 'business', ${business.id},
                    ${tx.json({ retentionDays: BUSINESS_RETENTION_DAYS, files: objects.length } as never)})`;
        }
      });
    }
    const result = { purgedBusinesses: due.length, removedFiles };
    await withSystem((tx) => tx`update app.cron_runs set finished_at = now(), status = 'ok', result = ${tx.json(result as never)} where id = ${run!.id}`);
    return result;
  } catch (error) {
    await withSystem((tx) => tx`update app.cron_runs set finished_at = now(), status = 'failed', error = ${String((error as Error).message).slice(0, 500)}
      where id = ${run!.id}`).catch(() => undefined);
    throw error;
  }
}
