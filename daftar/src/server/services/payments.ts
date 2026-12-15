import "server-only";
import { isUuid } from "@/server/db";
import { AppError } from "@/server/errors";
import { can, tenantTx, type BusinessContext } from "@/server/context";
import { paymentInputSchema } from "@/lib/validation/payment";
import { fieldErrors } from "@/lib/validation/common";
import { audit, likePattern, pageParams, toPage, type Page } from "./common";
import { recomputeOrder } from "./orders";
import type { PaymentSummary } from "@/lib/finance";

/**
 * Merchant payments (System B: money the merchant collects from their customers).
 * Completely separate from Daftar's own subscription billing (services/billing.ts).
 * Records are append-only: corrections are voids (with a reason) or refunds.
 */
export async function recordPayment(ctx: BusinessContext, raw: unknown): Promise<{ id: string; summary: PaymentSummary; duplicate: boolean }> {
  if (!can(ctx, "payments.write")) throw new AppError("forbidden");
  const parsed = paymentInputSchema(ctx.business.currency).safeParse(raw);
  if (!parsed.success) throw new AppError("validation", "payment", { fieldErrors: fieldErrors(parsed.error) });
  const input = parsed.data;
  return tenantTx(ctx, async (tx) => {
    if (input.idempotencyKey) {
      const [dup] = await tx<{ id: string }[]>`
        select id from app.payments where business_id = ${ctx.business.id} and idempotency_key = ${input.idempotencyKey}`;
      if (dup) return { id: dup.id, summary: await recomputeOrder(tx, input.orderId), duplicate: true };
    }
    const [order] = await tx<{ id: string; customerId: string | null; status: string; outstandingMinor: number; paidMinor: number; refundedMinor: number }[]>`
      select id, customer_id, status, outstanding_minor, paid_minor, refunded_minor from app.orders
      where id = ${input.orderId} and business_id = ${ctx.business.id} and deleted_at is null for update`;
    if (!order) throw new AppError("not_found", "order");
    if (order.status === "draft") throw new AppError("invalid_state", "draft");
    if (input.kind === "refund" && input.amount! > order.paidMinor - order.refundedMinor) {
      // Cannot refund more than was collected.
      throw new AppError("validation", "refund_exceeds_paid", { fieldErrors: { amount: "refundExceedsPaid" } });
    }
    const [row] = await tx<{ id: string }[]>`
      insert into app.payments (business_id, order_id, customer_id, kind, amount_minor, method, refund_reason, is_deposit,
                                reference, note, paid_at, idempotency_key, recorded_by)
      values (${ctx.business.id}, ${order.id}, ${order.customerId}, ${input.kind}, ${input.amount}, ${input.method},
              ${input.kind === "refund" ? input.refundReason : null},
              ${input.kind === "payment" && input.amount! < order.outstandingMinor && order.status !== "completed"},
              ${input.reference}, ${input.note}, ${input.paidAt ? new Date(input.paidAt) : new Date()},
              ${input.idempotencyKey ?? null}, ${ctx.userId})
      returning id`;
    if (!row) throw new AppError("unknown");
    const summary = await recomputeOrder(tx, order.id);
    await audit(tx, ctx, input.kind === "refund" ? "payment.refunded" : "payment.recorded", "payment", row.id, {
      orderId: order.id,
      amountMinor: input.amount,
      method: input.method,
    });
    return { id: row.id, summary, duplicate: false };
  });
}

export async function voidPayment(ctx: BusinessContext, paymentId: string, reason: string): Promise<void> {
  if (!can(ctx, "payments.write")) throw new AppError("forbidden");
  if (!isUuid(paymentId)) throw new AppError("not_found");
  const why = reason.trim().slice(0, 300);
  if (why.length < 3) throw new AppError("validation", "reason", { fieldErrors: { reason: "requiredField" } });
  await tenantTx(ctx, async (tx) => {
    const [p] = await tx<{ orderId: string | null; status: string; provider: string | null }[]>`
      select order_id, status, provider from app.payments where id = ${paymentId} and business_id = ${ctx.business.id} for update`;
    if (!p) throw new AppError("not_found");
    if (p.status !== "succeeded" || p.provider) throw new AppError("invalid_state");
    await tx`update app.payments set status = 'voided', voided_at = now(), voided_by = ${ctx.userId}, void_reason = ${why}
      where id = ${paymentId}`;
    if (p.orderId) await recomputeOrder(tx, p.orderId);
    await audit(tx, ctx, "payment.voided", "payment", paymentId, { reason: why });
  });
}

export interface PaymentListRow {
  id: string;
  kind: "payment" | "refund";
  amountMinor: number;
  method: string;
  status: string;
  refundReason: string | null;
  reference: string | null;
  paidAt: Date;
  orderId: string | null;
  orderNumber: string | null;
  customerName: string | null;
  recordedByName: string | null;
}

export async function listPayments(
  ctx: BusinessContext,
  f: { q?: string; method?: string; kind?: string; from?: string; to?: string; page?: string | number; pageSize?: number },
): Promise<Page<PaymentListRow> & { totals: { inMinor: number; outMinor: number } }> {
  if (!can(ctx, "payments.read")) throw new AppError("forbidden");
  // Screens use 30 rows; exports ask for bigger pages (capped so one query stays bounded).
  const size = Math.min(Math.max(Math.trunc(f.pageSize ?? 30), 1), 5000);
  const { page, limit, offset } = pageParams(f.page, size);
  const tz = ctx.business.timezone;
  return tenantTx(ctx, async (tx) => {
    const q = f.q?.trim();
    const conds = [
      tx`p.business_id = ${ctx.business.id}`,
      ...(q ? [tx`(o.order_number ilike ${likePattern(q)} or o.customer_name ilike ${likePattern(q)} or p.reference ilike ${likePattern(q)})`] : []),
      ...(f.method && f.method !== "all" ? [tx`p.method = ${f.method}`] : []),
      ...(f.kind === "payment" || f.kind === "refund" ? [tx`p.kind = ${f.kind}`] : []),
      ...(f.from ? [tx`(p.paid_at at time zone ${tz})::date >= ${f.from}`] : []),
      ...(f.to ? [tx`(p.paid_at at time zone ${tz})::date <= ${f.to}`] : []),
    ];
    const where = conds.reduce((acc, c, i) => (i === 0 ? tx`${c}` : tx`${acc} and ${c}`));
    const [agg] = await tx<{ count: number; inMinor: number; outMinor: number }[]>`
      select count(*)::int as count,
        coalesce(sum(p.amount_minor) filter (where p.kind = 'payment' and p.status = 'succeeded'), 0)::bigint as in_minor,
        coalesce(sum(p.amount_minor) filter (where p.kind = 'refund' and p.status = 'succeeded'), 0)::bigint as out_minor
      from app.payments p left join app.orders o on o.id = p.order_id where ${where}`;
    const rows = await tx<PaymentListRow[]>`
      select p.id, p.kind, p.amount_minor, p.method, p.status, p.refund_reason, p.reference, p.paid_at,
             p.order_id, o.order_number, o.customer_name, pr.full_name as recorded_by_name
      from app.payments p
      left join app.orders o on o.id = p.order_id
      left join app.profiles pr on pr.id = p.recorded_by
      where ${where}
      order by p.paid_at desc, p.created_at desc
      limit ${limit} offset ${offset}`;
    return { ...toPage(rows, agg?.count ?? 0, page, limit), totals: { inMinor: agg?.inMinor ?? 0, outMinor: agg?.outMinor ?? 0 } };
  });
}

/** Open balances by customer (who has not paid me yet?). */
export async function outstandingByCustomer(ctx: BusinessContext, limit = 50) {
  if (!can(ctx, "payments.read")) throw new AppError("forbidden");
  return tenantTx(ctx, (tx) =>
    tx<{ customerId: string | null; customerName: string | null; customerPhone: string | null; orders: number; outstandingMinor: number; oldestOrderDate: string }[]>`
      select o.customer_id, max(o.customer_name) as customer_name, max(o.customer_phone) as customer_phone,
             count(*)::int as orders, sum(o.outstanding_minor)::bigint as outstanding_minor, min(o.order_date) as oldest_order_date
      from app.orders o
      where o.business_id = ${ctx.business.id} and o.deleted_at is null and o.outstanding_minor > 0
        and o.status not in ('draft', 'cancelled', 'returned')
      group by o.customer_id, case when o.customer_id is null then o.id end
      order by outstanding_minor desc
      limit ${limit}`,
  );
}
