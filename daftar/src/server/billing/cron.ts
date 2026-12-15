import "server-only";
import { pgMessage, withSystem } from "@/server/db";
import { SUBSCRIPTION_COLUMNS, systemAudit } from "./apply";
import { cronTransition, type SubscriptionRow } from "./logic";

/**
 * Daily (or hourly) billing housekeeping. Idempotent: each subscription is locked, its due transition is
 * computed with the pure cronTransition() rules, and once applied it no longer matches.
 *   trialing past trial_ends_at                → expired
 *   active past period end, cancel requested   → canceled
 *   active past period end, downgrade scheduled → new plan, past_due until paid (grace)
 *   active past period end, not renewed        → past_due, grace_until = period end + 7 days
 *   past_due past grace_until                  → expired (Free limits; data is never deleted)
 * Open checkouts past expires_at are marked expired. Every run is recorded in app.cron_runs.
 */

export interface BillingCronResult {
  checked: number;
  transitions: Record<string, number>;
  expiredCheckouts: number;
}

export async function runBillingCron(now: Date = new Date()): Promise<BillingCronResult> {
  const [run] = await withSystem((tx) => tx<{ id: number }[]>`insert into app.cron_runs (job) values ('billing') returning id`);
  try {
    const result = await withSystem(async (tx) => {
      const due = await tx.unsafe<SubscriptionRow[]>(
        `select ${SUBSCRIPTION_COLUMNS} from app.subscriptions
         where (status = 'trialing' and trial_ends_at <= $1)
            or (status = 'active' and current_period_end <= $1)
            or (status = 'past_due' and (grace_until is null or grace_until <= $1))
         order by id
         for update skip locked`,
        [now],
      );
      const transitions: Record<string, number> = {};
      for (const sub of due) {
        const tr = cronTransition(sub, now);
        if (!tr) continue;
        switch (tr.kind) {
          case "trial_expired":
          case "grace_ended":
            await tx`update app.subscriptions set status = ${tr.status} where id = ${sub.id}`;
            break;
          case "canceled_at_period_end":
            await tx`update app.subscriptions set status = 'canceled', canceled_at = coalesce(canceled_at, ${now}),
                scheduled_plan_id = null, scheduled_interval = null
              where id = ${sub.id}`;
            break;
          case "scheduled_change":
            await tx`update app.subscriptions set plan_id = ${tr.planId}, billing_interval = ${tr.interval}, status = ${tr.status},
                grace_until = ${tr.graceUntil}, scheduled_plan_id = null, scheduled_interval = null
              where id = ${sub.id}`;
            break;
          case "past_due":
            await tx`update app.subscriptions set status = 'past_due', grace_until = ${tr.graceUntil} where id = ${sub.id}`;
            break;
        }
        transitions[tr.kind] = (transitions[tr.kind] ?? 0) + 1;
        await systemAudit(tx, `billing.cron.${tr.kind}`, "subscription", sub.id, {
          ownerId: sub.ownerId,
          planId: sub.planId,
          from: sub.status,
          to: tr.status,
          ...(tr.kind === "scheduled_change" ? { newPlanId: tr.planId } : {}),
        });
      }
      const expired = await tx`update app.billing_checkouts set status = 'expired' where status = 'open' and expires_at <= ${now} returning id`;
      return { checked: due.length, transitions, expiredCheckouts: expired.length };
    });
    await withSystem((tx) => tx`update app.cron_runs set status = 'ok', finished_at = now(), result = ${tx.json(result as never)} where id = ${run!.id}`);
    return result;
  } catch (error) {
    await withSystem((tx) => tx`update app.cron_runs set status = 'failed', finished_at = now(), error = ${pgMessage(error).slice(0, 500)} where id = ${run!.id}`);
    throw error;
  }
}
