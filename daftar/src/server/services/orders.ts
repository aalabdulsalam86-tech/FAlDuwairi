import "server-only";
import type { Tx } from "@/server/db";
import { isUuid } from "@/server/db";
import { AppError } from "@/server/errors";
import { can, tenantTx, type BusinessContext } from "@/server/context";
import { audit, businessMonth, businessToday, likePattern, pageParams, toPage, type Page } from "./common";
import {
  calculateOrderAmounts,
  calculateOrderProfit,
  OPEN_ORDER_STATUSES,
  summarizePayments,
  type OrderStatus,
  type PaymentRecord,
  type PaymentStatus,
} from "@/lib/finance";
import { addDaysIso } from "@/lib/finance/period";
import { canTransition, EDITABLE_STATUSES, orderInputSchema, STATUS_TRANSITIONS, type OrderInput } from "@/lib/validation/order";
import { fieldErrors } from "@/lib/validation/common";
import type { KuwaitAddress } from "@/lib/kuwait/areas";


/** Statuses at which stock is held as sold, per business setting. */
function deductsStock(status: string, deductOn: "confirmed" | "completed"): boolean {
  if (deductOn === "completed") return status === "completed";
  return ["confirmed", "preparing", "ready", "out_for_delivery", "completed"].includes(status);
}

export function canSeeCosts(ctx: BusinessContext): boolean {
  return can(ctx, "products.costs") || can(ctx, "reports.financial");
}

export function canSeeMoney(ctx: BusinessContext): boolean {
  return can(ctx, "orders.write") || can(ctx, "payments.read") || can(ctx, "reports.financial");
}

/**
 * Runs fn with RLS lifted inside the current transaction. Only for derived fields (payment summary,
 * profit) after the service has already checked the caller's permission for the triggering action.
 */
export async function elevated<T>(tx: Tx, fn: () => Promise<T>): Promise<T> {
  await tx.unsafe("reset role");
  try {
    return await fn();
  } finally {
    await tx.unsafe("set local role app_user");
  }
}

/** Recomputes payment status, outstanding balance and profit from the order and its payment ledger. */
export async function recomputeOrder(tx: Tx, orderId: string) {
  return elevated(tx, async () => {
    const [o] = await tx<
      { status: OrderStatus; totalMinor: number; taxMinor: number; cogsMinor: number; cogsComplete: boolean; directCostsMinor: number }[]
    >`select status, total_minor, tax_minor, cogs_minor, cogs_complete, direct_costs_minor
      from app.orders where id = ${orderId} for update`;
    if (!o) throw new AppError("not_found");
    const payments = await tx<PaymentRecord[]>`
      select kind, amount_minor, status, refund_reason from app.payments where order_id = ${orderId}`;
    const s = summarizePayments({ totalMinor: o.totalMinor, status: o.status, payments });
    const p = calculateOrderProfit({ ...o, allowanceMinor: s.allowanceMinor });
    await tx`update app.orders set
        paid_minor = ${s.paidMinor}, refunded_minor = ${s.refundedMinor}, allowance_minor = ${s.allowanceMinor},
        outstanding_minor = ${s.outstandingMinor}, payment_status = ${s.paymentStatus},
        net_sales_minor = ${p.netSalesMinor}, gross_profit_minor = ${p.grossProfitMinor},
        contribution_minor = ${p.contributionMinor}
      where id = ${orderId}`;
    return s;
  });
}

interface ProductRow {
  id: string;
  nameAr: string;
  costMinor: number | null;
  packagingCostMinor: number | null;
  isActive: boolean;
}
interface VariantRow {
  id: string;
  productId: string;
  costMinor: number | null;
}

async function loadSettings(tx: Tx, businessId: string) {
  const [s] = await tx<
    { inventoryEnabled: boolean; stockDeductOn: "confirmed" | "completed"; maxOrdersPerDay: number | null; closedWeekdays: number[] }[]
  >`select inventory_enabled, stock_deduct_on, max_orders_per_day, closed_weekdays from app.business_settings where business_id = ${businessId}`;
  return s ?? { inventoryEnabled: false, stockDeductOn: "confirmed" as const, maxOrdersPerDay: null, closedWeekdays: [] };
}

async function resolveCustomer(tx: Tx, ctx: BusinessContext, input: OrderInput) {
  if (input.customerId) {
    const [c] = await tx<{ id: string; name: string; phone: string | null }[]>`
      select id, name, phone from app.customers where id = ${input.customerId} and business_id = ${ctx.business.id} and deleted_at is null`;
    if (!c) throw new AppError("not_found", "customer");
    return c;
  }
  if (input.customerPhone) {
    const [existing] = await tx<{ id: string; name: string; phone: string | null }[]>`
      select id, name, phone from app.customers
      where business_id = ${ctx.business.id} and phone = ${input.customerPhone} and deleted_at is null`;
    if (existing) return existing;
  }
  if ((input.customerName || input.customerPhone) && can(ctx, "customers.write")) {
    const [created] = await tx<{ id: string; name: string; phone: string | null }[]>`
      insert into app.customers (business_id, name, phone, whatsapp, created_by)
      values (${ctx.business.id}, ${input.customerName ?? input.customerPhone}, ${input.customerPhone}, ${input.customerPhone}, ${ctx.userId})
      returning id, name, phone`;
    return created ?? null;
  }
  if (input.customerName || input.customerPhone) {
    return { id: null, name: input.customerName ?? input.customerPhone ?? "", phone: input.customerPhone };
  }
  return null;
}

interface PreparedItems {
  rows: {
    productId: string | null;
    variantId: string | null;
    name: string;
    options: string | null;
    quantity: number;
    unitPriceMinor: number;
    unitCostMinor: number | null;
  }[];
  productPackagingMinor: number | null;
}

async function prepareItems(
  tx: Tx,
  ctx: BusinessContext,
  input: OrderInput,
  previousCosts: Map<string, number | null> = new Map(),
): Promise<PreparedItems> {
  const productIds = [...new Set(input.items.map((i) => i.productId).filter((x): x is string => !!x))];
  const variantIds = [...new Set(input.items.map((i) => i.variantId).filter((x): x is string => !!x))];
  const products = productIds.length
    ? await tx<ProductRow[]>`select id, name_ar, cost_minor, packaging_cost_minor, is_active from app.products
        where business_id = ${ctx.business.id} and id = any(${productIds}::uuid[]) and deleted_at is null`
    : [];
  const variants = variantIds.length
    ? await tx<VariantRow[]>`select id, product_id, cost_minor from app.product_variants
        where business_id = ${ctx.business.id} and id = any(${variantIds}::uuid[])`
    : [];
  const pMap = new Map(products.map((p) => [p.id, p]));
  const vMap = new Map(variants.map((v) => [v.id, v]));
  const showCosts = canSeeCosts(ctx);
  let packaging: number | null = null;
  const rows = input.items.map((item) => {
    const product = item.productId ? pMap.get(item.productId) : undefined;
    if (item.productId && !product) throw new AppError("not_found", "product");
    const variant = item.variantId ? vMap.get(item.variantId) : undefined;
    if (item.variantId && (!variant || variant.productId !== item.productId)) throw new AppError("not_found", "variant");
    // Cost snapshot: typed cost (only from staff allowed to see costs), else the catalogue cost
    // at the time of the order. Unknown stays null — never zero.
    const key = `${item.productId ?? ""}:${item.variantId ?? ""}:${item.name}`;
    let unitCost: number | null = showCosts ? item.unitCost : null;
    if (unitCost === null && previousCosts.has(key)) unitCost = previousCosts.get(key) ?? null;
    if (unitCost === null && product) unitCost = variant?.costMinor ?? product.costMinor;
    if (product?.packagingCostMinor) packaging = (packaging ?? 0) + product.packagingCostMinor * item.quantity;
    return {
      productId: item.productId,
      variantId: item.variantId,
      name: item.name,
      options: item.options,
      quantity: item.quantity,
      unitPriceMinor: item.unitPrice ?? 0,
      unitCostMinor: unitCost,
    };
  });
  return { rows, productPackagingMinor: packaging };
}

function orderNumber(prefix: string, year: number, seq: number): string {
  return `${prefix}-${year}-${String(seq).padStart(4, "0")}`;
}

async function capacityWarnings(tx: Tx, ctx: BusinessContext, deliveryDate: string | null, excludeId?: string): Promise<string[]> {
  if (!deliveryDate) return [];
  const settings = await loadSettings(tx, ctx.business.id);
  const warnings: string[] = [];
  const weekday = new Date(`${deliveryDate}T12:00:00Z`).getUTCDay();
  if (settings.closedWeekdays.includes(weekday)) warnings.push("closed_day");
  if (settings.maxOrdersPerDay) {
    const [row] = await tx<{ count: number }[]>`
      select count(*)::int as count from app.orders
      where business_id = ${ctx.business.id} and delivery_date = ${deliveryDate} and deleted_at is null
        and status not in ('cancelled', 'draft', 'returned') ${excludeId ? tx`and id <> ${excludeId}` : tx``}`;
    if ((row?.count ?? 0) >= settings.maxOrdersPerDay) warnings.push("capacity_full");
  }
  if (deliveryDate < businessToday(ctx)) warnings.push("date_in_past");
  return warnings;
}

function parseInput(ctx: BusinessContext, raw: unknown): OrderInput {
  const parsed = orderInputSchema(ctx.business.currency).safeParse(raw);
  if (!parsed.success) throw new AppError("validation", "order", { fieldErrors: fieldErrors(parsed.error) });
  return parsed.data;
}

async function insertItems(tx: Tx, ctx: BusinessContext, orderId: string, items: PreparedItems["rows"], lines: { lineSubtotalMinor: number }[]) {
  const values = items.map((it, i) => ({
    business_id: ctx.business.id,
    order_id: orderId,
    product_id: it.productId,
    variant_id: it.variantId,
    name: it.name,
    options: it.options,
    quantity: it.quantity,
    unit_price_minor: it.unitPriceMinor,
    unit_cost_minor: it.unitCostMinor,
    line_subtotal_minor: lines[i]!.lineSubtotalMinor,
    sort: i,
  }));
  await tx`insert into app.order_items ${tx(values)}`;
}

export interface CreateOrderResult {
  id: string;
  orderNumber: string;
  warnings: string[];
  duplicate: boolean;
}

export async function createOrder(ctx: BusinessContext, raw: unknown): Promise<CreateOrderResult> {
  if (!can(ctx, "orders.write")) throw new AppError("forbidden");
  const input = parseInput(ctx, raw);
  return tenantTx(ctx, async (tx) => {
    if (input.clientRequestId) {
      const [dup] = await tx<{ id: string; orderNumber: string }[]>`
        select id, order_number from app.orders where business_id = ${ctx.business.id} and client_request_id = ${input.clientRequestId}`;
      if (dup) return { id: dup.id, orderNumber: dup.orderNumber, warnings: [], duplicate: true };
    }
    const prepared = await prepareItems(tx, ctx, input);
    const amounts = calculateOrderAmounts({
      items: prepared.rows,
      discountMinor: input.discount ?? 0,
      deliveryFeeMinor: input.deliveryFee ?? 0,
      customizationCostMinor: input.customizationCost,
      packagingCostMinor: input.packagingCost ?? prepared.productPackagingMinor,
      courierCostMinor: input.courierCost,
      processingFeeMinor: input.processingFee,
    });
    if (input.status !== "draft" && !ctx.business.isDemo) {
      await tx`select app.consume_usage(${ctx.business.id}, 'orders', ${businessMonth(ctx)}, ${ctx.entitlements.limits.ordersPerMonth})`;
    }
    const customer = await resolveCustomer(tx, ctx, input);
    const orderDate = input.orderDate ?? businessToday(ctx);
    const year = Number(orderDate.slice(0, 4));
    const [{ nextCounter: seq } = { nextCounter: 0 }] = await tx<{ nextCounter: number }[]>`
      select app.next_counter(${ctx.business.id}, 'order', ${year}) as next_counter`;
    const number = orderNumber(ctx.business.orderPrefix, year, seq);
    const address: KuwaitAddress | null = input.fulfillment === "delivery" && input.address ? input.address : null;
    const now = new Date();
    const [order] = await tx<{ id: string }[]>`
      insert into app.orders (
        business_id, order_number, client_request_id, customer_id, customer_name, customer_phone, status, channel,
        priority, order_date, prep_date, delivery_date, delivery_slot, fulfillment, delivery_address,
        recipient_name, recipient_phone, gift_message, is_anonymous_gift, customer_notes, internal_notes,
        payment_link, assigned_to, driver_id,
        subtotal_minor, discount_minor, delivery_fee_minor, tax_minor, total_minor,
        customization_cost_minor, packaging_cost_minor, courier_cost_minor, processing_fee_minor,
        cogs_minor, cogs_complete, direct_costs_minor,
        net_sales_minor, gross_profit_minor, contribution_minor, outstanding_minor,
        confirmed_at, created_by
      ) values (
        ${ctx.business.id}, ${number}, ${input.clientRequestId}, ${customer?.id ?? null}, ${customer?.name ?? null},
        ${customer?.phone ?? null}, ${input.status}, ${input.channel}, ${input.priority}, ${orderDate},
        ${input.prepDate}, ${input.deliveryDate}, ${input.deliverySlot}, ${input.fulfillment},
        ${address ? tx.json(address as never) : null}, ${input.recipientName}, ${input.recipientPhone},
        ${input.giftMessage}, ${input.isAnonymousGift}, ${input.customerNotes}, ${input.internalNotes},
        ${input.paymentLink}, ${input.assignedTo}, ${input.driverId},
        ${amounts.subtotalMinor}, ${amounts.discountMinor}, ${amounts.deliveryFeeMinor}, ${amounts.taxMinor}, ${amounts.totalMinor},
        ${input.customizationCost}, ${input.packagingCost ?? prepared.productPackagingMinor}, ${input.courierCost}, ${input.processingFee},
        ${amounts.cogsMinor}, ${amounts.cogsComplete}, ${amounts.directCostsMinor},
        ${amounts.totalMinor - amounts.taxMinor}, ${amounts.totalMinor - amounts.taxMinor - amounts.cogsMinor},
        ${amounts.totalMinor - amounts.taxMinor - amounts.cogsMinor - amounts.directCostsMinor},
        ${amounts.totalMinor},
        ${input.status === "confirmed" ? now : null}, ${ctx.userId}
      ) returning id`;
    if (!order) throw new AppError("unknown");
    await insertItems(tx, ctx, order.id, prepared.rows, amounts.lines);

    if (input.deposit?.amount && input.deposit.amount > 0) {
      if (!can(ctx, "payments.write")) throw new AppError("forbidden", "payments.write");
      await tx`insert into app.payments (business_id, order_id, customer_id, kind, amount_minor, method, is_deposit, reference, recorded_by)
        values (${ctx.business.id}, ${order.id}, ${customer?.id ?? null}, 'payment', ${input.deposit.amount}, ${input.deposit.method},
                ${amounts.totalMinor > input.deposit.amount}, ${input.deposit.reference}, ${ctx.userId})`;
    }
    await recomputeOrder(tx, order.id);
    const settings = await loadSettings(tx, ctx.business.id);
    if (deductsStock(input.status, settings.stockDeductOn)) {
      await tx`select app.order_stock(${order.id}, 'deduct')`;
    }
    const warnings = await capacityWarnings(tx, ctx, input.deliveryDate, order.id);
    await audit(tx, ctx, "order.created", "order", order.id, { orderNumber: number, totalMinor: amounts.totalMinor });
    return { id: order.id, orderNumber: number, warnings, duplicate: false };
  });
}

export async function updateOrder(ctx: BusinessContext, orderId: string, raw: unknown): Promise<{ warnings: string[] }> {
  if (!can(ctx, "orders.write")) throw new AppError("forbidden");
  if (!isUuid(orderId)) throw new AppError("not_found");
  const input = parseInput(ctx, raw);
  return tenantTx(ctx, async (tx) => {
    const [current] = await tx<{ status: string; customerId: string | null }[]>`
      select status, customer_id from app.orders where id = ${orderId} and business_id = ${ctx.business.id} and deleted_at is null for update`;
    if (!current) throw new AppError("not_found");
    if (!(EDITABLE_STATUSES as readonly string[]).includes(current.status)) throw new AppError("invalid_state");
    const previous = await tx<{ productId: string | null; variantId: string | null; name: string; unitCostMinor: number | null }[]>`
      select product_id, variant_id, name, unit_cost_minor from app.order_items where order_id = ${orderId}`;
    const previousCosts = new Map(previous.map((p) => [`${p.productId ?? ""}:${p.variantId ?? ""}:${p.name}`, p.unitCostMinor]));
    const prepared = await prepareItems(tx, ctx, input, previousCosts);
    const amounts = calculateOrderAmounts({
      items: prepared.rows,
      discountMinor: input.discount ?? 0,
      deliveryFeeMinor: input.deliveryFee ?? 0,
      customizationCostMinor: input.customizationCost,
      packagingCostMinor: input.packagingCost,
      courierCostMinor: input.courierCost,
      processingFeeMinor: input.processingFee,
    });
    const customer = await resolveCustomer(tx, ctx, input);
    const address = input.fulfillment === "delivery" && input.address ? input.address : null;

    // Replace items: give back any stock held by the old lines first, then take it for the new ones.
    await tx`select app.order_stock(${orderId}, 'restore')`;
    await tx`delete from app.order_items where order_id = ${orderId}`;
    await insertItems(tx, ctx, orderId, prepared.rows, amounts.lines);
    await tx`update app.orders set
        customer_id = ${customer?.id ?? null}, customer_name = ${customer?.name ?? null}, customer_phone = ${customer?.phone ?? null},
        channel = ${input.channel}, priority = ${input.priority}, order_date = ${input.orderDate ?? businessToday(ctx)},
        prep_date = ${input.prepDate}, delivery_date = ${input.deliveryDate}, delivery_slot = ${input.deliverySlot},
        fulfillment = ${input.fulfillment}, delivery_address = ${address ? tx.json(address as never) : null},
        recipient_name = ${input.recipientName}, recipient_phone = ${input.recipientPhone}, gift_message = ${input.giftMessage},
        is_anonymous_gift = ${input.isAnonymousGift}, customer_notes = ${input.customerNotes}, internal_notes = ${input.internalNotes},
        payment_link = ${input.paymentLink}, assigned_to = ${input.assignedTo}, driver_id = ${input.driverId},
        subtotal_minor = ${amounts.subtotalMinor}, discount_minor = ${amounts.discountMinor},
        delivery_fee_minor = ${amounts.deliveryFeeMinor}, tax_minor = ${amounts.taxMinor}, total_minor = ${amounts.totalMinor},
        customization_cost_minor = ${input.customizationCost}, packaging_cost_minor = ${input.packagingCost},
        courier_cost_minor = ${input.courierCost}, processing_fee_minor = ${input.processingFee},
        cogs_minor = ${amounts.cogsMinor}, cogs_complete = ${amounts.cogsComplete}, direct_costs_minor = ${amounts.directCostsMinor},
        allowance_minor = 0, net_sales_minor = ${amounts.totalMinor - amounts.taxMinor},
        gross_profit_minor = ${amounts.totalMinor - amounts.taxMinor - amounts.cogsMinor},
        contribution_minor = ${amounts.totalMinor - amounts.taxMinor - amounts.cogsMinor - amounts.directCostsMinor}
      where id = ${orderId}`;
    await recomputeOrder(tx, orderId);
    const settings = await loadSettings(tx, ctx.business.id);
    if (deductsStock(current.status, settings.stockDeductOn)) await tx`select app.order_stock(${orderId}, 'deduct')`;
    const warnings = await capacityWarnings(tx, ctx, input.deliveryDate, orderId);
    await audit(tx, ctx, "order.updated", "order", orderId, { totalMinor: amounts.totalMinor });
    return { warnings };
  });
}

/**
 * Statuses this user may move an order to. Staff without orders.write may only move orders forward
 * through fulfilment; a driver only on orders assigned to them.
 */
export function statusTargets(ctx: BusinessContext, from: OrderStatus, driverId: string | null): OrderStatus[] {
  const next = (STATUS_TRANSITIONS[from] ?? []) as readonly OrderStatus[];
  if (can(ctx, "orders.write")) return [...next];
  const allowed: OrderStatus[] = [];
  if (can(ctx, "orders.status")) allowed.push("preparing", "ready", "out_for_delivery");
  if (can(ctx, "deliveries.update") && driverId === ctx.userId) allowed.push("out_for_delivery", "completed", "ready");
  return next.filter((s) => allowed.includes(s));
}

export async function changeOrderStatus(
  ctx: BusinessContext,
  orderId: string,
  to: OrderStatus,
  opts: { reason?: string | null } = {},
): Promise<{ warnings: string[] }> {
  if (!isUuid(orderId)) throw new AppError("not_found");
  const mayUpdate = can(ctx, "orders.write") || can(ctx, "orders.status") || can(ctx, "deliveries.update");
  if (!mayUpdate) throw new AppError("forbidden");
  return tenantTx(ctx, async (tx) => {
    const [o] = await tx<{ status: OrderStatus; driverId: string | null; assignedTo: string | null }[]>`
      select status, driver_id, assigned_to from app.orders
      where id = ${orderId} and business_id = ${ctx.business.id} and deleted_at is null for update`;
    if (!o) throw new AppError("not_found");
    if (!canTransition(o.status, to)) throw new AppError("invalid_state", `${o.status}->${to}`);
    if (!statusTargets(ctx, o.status, o.driverId).includes(to)) throw new AppError("forbidden");
    const warnings: string[] = [];
    if (o.status === "draft" && to !== "cancelled" && !ctx.business.isDemo) {
      await tx`select app.consume_usage(${ctx.business.id}, 'orders', ${businessMonth(ctx)}, ${ctx.entitlements.limits.ordersPerMonth})`;
    }
    await tx`update app.orders set
        status = ${to},
        cancel_reason = ${to === "cancelled" ? (opts.reason ?? null) : null},
        confirmed_at = case when ${to} = 'confirmed' and confirmed_at is null then now() else confirmed_at end,
        completed_at = case when ${to} = 'completed' then now() else completed_at end,
        cancelled_at = case when ${to} = 'cancelled' then now() when ${to} = 'pending' then null else cancelled_at end,
        delivered_at = case when ${to} = 'completed' and fulfillment = 'delivery' then coalesce(delivered_at, now()) else delivered_at end
      where id = ${orderId}`;
    const settings = await loadSettings(tx, ctx.business.id);
    if (to === "cancelled") await tx`select app.order_stock(${orderId}, 'restore')`;
    else if (to === "returned") await tx`select app.order_stock(${orderId}, 'return')`;
    else if (deductsStock(to, settings.stockDeductOn)) await tx`select app.order_stock(${orderId}, 'deduct')`;
    const summary = await recomputeOrder(tx, orderId);
    if ((to === "cancelled" || to === "returned") && summary.outstandingMinor < 0) warnings.push("refund_due");
    await audit(tx, ctx, "order.status_changed", "order", orderId, { from: o.status, to, reason: opts.reason ?? null });
    return { warnings };
  });
}

export async function deleteDraftOrder(ctx: BusinessContext, orderId: string): Promise<void> {
  if (!can(ctx, "orders.write")) throw new AppError("forbidden");
  await tenantTx(ctx, async (tx) => {
    const [o] = await tx<{ status: string; paidMinor: number }[]>`
      select status, paid_minor from app.orders where id = ${orderId} and business_id = ${ctx.business.id} and deleted_at is null for update`;
    if (!o) throw new AppError("not_found");
    if (o.status !== "draft" || o.paidMinor > 0) throw new AppError("invalid_state");
    await tx`update app.orders set deleted_at = now() where id = ${orderId}`;
    await audit(tx, ctx, "order.draft_deleted", "order", orderId);
  });
}

export async function recordDeliveryFailure(ctx: BusinessContext, orderId: string, reason: string): Promise<void> {
  if (!(can(ctx, "orders.write") || can(ctx, "deliveries.update"))) throw new AppError("forbidden");
  await tenantTx(ctx, async (tx) => {
    const rows = await tx`update app.orders set delivery_failed_at = now(), delivery_failure_reason = ${reason.slice(0, 300)},
        status = case when status = 'out_for_delivery' then 'ready' else status end
      where id = ${orderId} and business_id = ${ctx.business.id} and deleted_at is null returning id`;
    if (rows.length === 0) throw new AppError("not_found");
    await audit(tx, ctx, "order.delivery_failed", "order", orderId, { reason });
  });
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

export interface OrderListRow {
  id: string;
  orderNumber: string;
  customerId: string | null;
  customerName: string | null;
  customerPhone: string | null;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  channel: string | null;
  priority: string;
  orderDate: string;
  deliveryDate: string | null;
  deliverySlot: string | null;
  fulfillment: string;
  totalMinor: number | null;
  paidMinor: number | null;
  outstandingMinor: number | null;
  itemsSummary: string | null;
  itemCount: number;
  area: string | null;
  assignedTo: string | null;
  createdAt: Date;
}

export const ATTENTION_FILTERS = [
  "needs_confirmation",
  "to_prepare",
  "due_today",
  "due_tomorrow",
  "overdue",
  "unpaid",
  "upcoming_deliveries",
] as const;
export type AttentionFilter = (typeof ATTENTION_FILTERS)[number];

export interface OrderFilters {
  q?: string;
  status?: string;
  paymentStatus?: string;
  channel?: string;
  from?: string;
  to?: string;
  dateField?: "order" | "delivery";
  minTotal?: number | null;
  maxTotal?: number | null;
  assignedTo?: string;
  attention?: string;
  customerId?: string;
  productId?: string;
  sort?: string;
  page?: string | number;
  pageSize?: number;
}

const SORTS: Record<string, string> = {
  newest: "o.created_at desc",
  oldest: "o.created_at asc",
  delivery: "o.delivery_date asc nulls last, o.delivery_slot asc nulls last",
  total_desc: "o.total_minor desc",
  total_asc: "o.total_minor asc",
  outstanding: "o.outstanding_minor desc",
};

export async function listOrders(ctx: BusinessContext, f: OrderFilters): Promise<Page<OrderListRow>> {
  const { page, limit, offset } = pageParams(f.page, f.pageSize ?? 25);
  const today = businessToday(ctx);
  const tomorrow = addDaysIso(today, 1);
  const open = OPEN_ORDER_STATUSES as readonly string[];
  const showMoney = canSeeMoney(ctx);
  // Own keys only: "constructor" or "__proto__" from the query string must not reach ORDER BY.
  const sort = f.sort && Object.hasOwn(SORTS, f.sort) ? SORTS[f.sort]! : SORTS.newest!;
  return tenantTx(ctx, async (tx) => {
    const q = f.q?.trim();
    const conditions = [
      tx`o.business_id = ${ctx.business.id}`,
      tx`o.deleted_at is null`,
      ...(q
        ? [
            tx`(o.order_number ilike ${likePattern(q)} or o.customer_name ilike ${likePattern(q)}
               or o.customer_phone ilike ${likePattern(q.replace(/\s/g, ""))}
               or exists (select 1 from app.order_items i where i.order_id = o.id and i.name ilike ${likePattern(q)}))`,
          ]
        : []),
      ...(f.status && f.status !== "all" ? [f.status === "open" ? tx`o.status = any(${open as string[]})` : tx`o.status = ${f.status}`] : [tx`(o.status <> 'draft' or o.created_by = ${ctx.userId})`]),
      ...(f.paymentStatus && f.paymentStatus !== "all" ? [tx`o.payment_status = ${f.paymentStatus}`] : []),
      ...(f.channel && f.channel !== "all" ? [tx`o.channel = ${f.channel}`] : []),
      ...(f.from ? [f.dateField === "delivery" ? tx`o.delivery_date >= ${f.from}` : tx`o.order_date >= ${f.from}`] : []),
      ...(f.to ? [f.dateField === "delivery" ? tx`o.delivery_date <= ${f.to}` : tx`o.order_date <= ${f.to}`] : []),
      ...(f.minTotal != null ? [tx`o.total_minor >= ${f.minTotal}`] : []),
      ...(f.maxTotal != null ? [tx`o.total_minor <= ${f.maxTotal}`] : []),
      ...(f.assignedTo && isUuid(f.assignedTo) ? [tx`(o.assigned_to = ${f.assignedTo} or o.driver_id = ${f.assignedTo})`] : []),
      ...(f.customerId && isUuid(f.customerId) ? [tx`o.customer_id = ${f.customerId}`] : []),
      ...(f.productId && isUuid(f.productId) ? [tx`exists (select 1 from app.order_items i where i.order_id = o.id and i.product_id = ${f.productId})`] : []),
    ];
    switch (f.attention) {
      case "needs_confirmation":
        conditions.push(tx`o.status = 'pending'`);
        break;
      case "to_prepare":
        conditions.push(tx`o.status in ('confirmed', 'preparing') and coalesce(o.prep_date, o.delivery_date, o.order_date) <= ${tomorrow}`);
        break;
      case "due_today":
        conditions.push(tx`o.delivery_date = ${today} and o.status = any(${open as string[]})`);
        break;
      case "due_tomorrow":
        conditions.push(tx`o.delivery_date = ${tomorrow} and o.status = any(${open as string[]})`);
        break;
      case "overdue":
        conditions.push(tx`o.delivery_date < ${today} and o.status = any(${open as string[]})`);
        break;
      case "unpaid":
        conditions.push(tx`o.outstanding_minor > 0 and o.status not in ('draft', 'cancelled', 'returned')`);
        break;
      case "upcoming_deliveries":
        conditions.push(tx`o.fulfillment = 'delivery' and o.delivery_date between ${today} and ${addDaysIso(today, 2)} and o.status = any(${open as string[]})`);
        break;
    }
    const where = conditions.reduce((acc, c, i) => (i === 0 ? tx`${c}` : tx`${acc} and ${c}`));
    const [{ count } = { count: 0 }] = await tx<{ count: number }[]>`select count(*)::int as count from app.orders o where ${where}`;
    const rows = await tx<OrderListRow[]>`
      select o.id, o.order_number, o.customer_id, o.customer_name, o.customer_phone, o.status, o.payment_status, o.channel,
             o.priority, o.order_date, o.delivery_date, o.delivery_slot, o.fulfillment,
             o.total_minor, o.paid_minor, o.outstanding_minor, o.assigned_to, o.created_at,
             o.delivery_address ->> 'area' as area,
             (select string_agg(i.quantity || '× ' || i.name, '، ' order by i.sort) from app.order_items i where i.order_id = o.id) as items_summary,
             (select coalesce(sum(i.quantity), 0)::int from app.order_items i where i.order_id = o.id) as item_count
      from app.orders o
      where ${where}
      order by ${tx.unsafe(sort)}
      limit ${limit} offset ${offset}`;
    const safeRows = showMoney ? rows : rows.map((r) => ({ ...r, totalMinor: null, paidMinor: null, outstandingMinor: null }));
    return toPage(safeRows, count, page, limit);
  });
}

export interface OrderDetail {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  customerId: string | null;
  customerName: string | null;
  customerPhone: string | null;
  customerLanguage: "ar" | "en" | null;
  channel: string | null;
  priority: string;
  orderDate: string;
  prepDate: string | null;
  deliveryDate: string | null;
  deliverySlot: string | null;
  fulfillment: "delivery" | "pickup" | "none";
  deliveryAddress: KuwaitAddress | null;
  recipientName: string | null;
  recipientPhone: string | null;
  giftMessage: string | null;
  isAnonymousGift: boolean;
  customerNotes: string | null;
  internalNotes: string | null;
  paymentLink: string | null;
  assignedTo: string | null;
  driverId: string | null;
  deliveredAt: Date | null;
  deliveryFailedAt: Date | null;
  deliveryFailureReason: string | null;
  subtotalMinor: number;
  discountMinor: number;
  deliveryFeeMinor: number;
  taxMinor: number;
  totalMinor: number;
  customizationCostMinor: number | null;
  packagingCostMinor: number | null;
  courierCostMinor: number | null;
  processingFeeMinor: number | null;
  cogsMinor: number;
  cogsComplete: boolean;
  directCostsMinor: number;
  paidMinor: number;
  refundedMinor: number;
  allowanceMinor: number;
  outstandingMinor: number;
  netSalesMinor: number;
  grossProfitMinor: number;
  contributionMinor: number;
  confirmedAt: Date | null;
  completedAt: Date | null;
  cancelledAt: Date | null;
  cancelReason: string | null;
  createdAt: Date;
  updatedAt: Date;
  createdByName: string | null;
  items: {
    id: string;
    productId: string | null;
    variantId: string | null;
    name: string;
    options: string | null;
    quantity: number;
    unitPriceMinor: number;
    unitCostMinor: number | null;
    lineSubtotalMinor: number;
    stockDeducted: boolean;
  }[];
  payments: {
    id: string;
    kind: "payment" | "refund";
    amountMinor: number;
    method: string;
    status: string;
    refundReason: string | null;
    isDeposit: boolean;
    reference: string | null;
    note: string | null;
    paidAt: Date;
    voidedAt: Date | null;
    voidReason: string | null;
    recordedByName: string | null;
  }[];
  history: { id: string; fromStatus: string | null; toStatus: string; note: string | null; createdAt: Date; changedByName: string | null }[];
  invoices: { id: string; invoiceNumber: string; status: string; issueDate: string }[];
  attachments: { id: string; fileName: string; mimeType: string; sizeBytes: number; createdAt: Date }[];
  communications: { id: string; templateKey: string | null; action: string; createdAt: Date; byName: string | null }[];
  canSeeCosts: boolean;
  canSeeMoney: boolean;
}

export async function getOrder(ctx: BusinessContext, orderId: string): Promise<OrderDetail | null> {
  if (!isUuid(orderId)) return null;
  const showCosts = canSeeCosts(ctx);
  const showMoney = canSeeMoney(ctx);
  return tenantTx(ctx, async (tx) => {
    const [o] = await tx<Omit<OrderDetail, "items" | "payments" | "history" | "invoices" | "attachments" | "communications" | "canSeeCosts" | "canSeeMoney">[]>`
      select o.*, c.preferred_language as customer_language, p.full_name as created_by_name
      from app.orders o
      left join app.customers c on c.id = o.customer_id
      left join app.profiles p on p.id = o.created_by
      where o.id = ${orderId} and o.business_id = ${ctx.business.id} and o.deleted_at is null`;
    if (!o) return null;
    const items = await tx<OrderDetail["items"]>`
      select id, product_id, variant_id, name, options, quantity, unit_price_minor, unit_cost_minor, line_subtotal_minor, stock_deducted
      from app.order_items where order_id = ${orderId} order by sort`;
    const payments = can(ctx, "payments.read")
      ? await tx<OrderDetail["payments"]>`
          select pay.id, pay.kind, pay.amount_minor, pay.method, pay.status, pay.refund_reason, pay.is_deposit, pay.reference,
                 pay.note, pay.paid_at, pay.voided_at, pay.void_reason, pr.full_name as recorded_by_name
          from app.payments pay left join app.profiles pr on pr.id = pay.recorded_by
          where pay.order_id = ${orderId} order by pay.paid_at, pay.created_at`
      : [];
    const history = await tx<OrderDetail["history"]>`
      select h.id, h.from_status, h.to_status, h.note, h.created_at, pr.full_name as changed_by_name
      from app.order_status_history h left join app.profiles pr on pr.id = h.changed_by
      where h.order_id = ${orderId} order by h.created_at`;
    const invoices = can(ctx, "invoices.read")
      ? await tx<OrderDetail["invoices"]>`select id, invoice_number, status, issue_date from app.invoices where order_id = ${orderId} order by created_at`
      : [];
    const attachments = await tx<OrderDetail["attachments"]>`
      select id, file_name, mime_type, size_bytes, created_at from app.order_attachments where order_id = ${orderId} order by created_at`;
    const communications = await tx<OrderDetail["communications"]>`
      select ce.id, ce.template_key, ce.action, ce.created_at, pr.full_name as by_name
      from app.communication_events ce left join app.profiles pr on pr.id = ce.created_by
      where ce.order_id = ${orderId} order by ce.created_at desc limit 20`;
    const detail: OrderDetail = { ...o, items, payments, history, invoices, attachments, communications, canSeeCosts: showCosts, canSeeMoney: showMoney };
    if (!showCosts) {
      detail.items = detail.items.map((i) => ({ ...i, unitCostMinor: null }));
      Object.assign(detail, {
        cogsMinor: 0,
        customizationCostMinor: null,
        packagingCostMinor: null,
        courierCostMinor: null,
        processingFeeMinor: null,
        directCostsMinor: 0,
        grossProfitMinor: 0,
        contributionMinor: 0,
      });
    }
    if (!showMoney) {
      const keepOutstanding = can(ctx, "deliveries.update") ? detail.outstandingMinor : 0;
      Object.assign(detail, {
        subtotalMinor: 0,
        discountMinor: 0,
        deliveryFeeMinor: 0,
        totalMinor: 0,
        paidMinor: 0,
        refundedMinor: 0,
        netSalesMinor: 0,
        outstandingMinor: keepOutstanding,
      });
      detail.items = detail.items.map((i) => ({ ...i, unitPriceMinor: 0, lineSubtotalMinor: 0 }));
    }
    return detail;
  });
}

/** Members that orders can be assigned to (preparation staff and drivers included). */
export async function listAssignees(ctx: BusinessContext) {
  return tenantTx(ctx, (tx) =>
    tx<{ userId: string; name: string; role: string }[]>`
      select m.user_id, coalesce(p.full_name, p.email) as name, m.role
      from app.business_members m join app.profiles p on p.id = m.user_id
      where m.business_id = ${ctx.business.id} and m.status = 'active' order by m.role, name`,
  );
}
