import "server-only";
import type { Tx } from "@/server/db";
import { isUuid } from "@/server/db";
import { AppError } from "@/server/errors";
import { can, tenantTx, type BusinessContext } from "@/server/context";
import { audit, businessToday, likePattern, pageParams, toPage, type Page } from "./common";
import { createOrder } from "./orders";
import { currentLink } from "./public-pages";
import { calculateOrderAmounts } from "@/lib/finance";
import { toDecimalString } from "@/lib/money";
import { fieldErrors } from "@/lib/validation/common";
import { EDITABLE_QUOTATION_STATUSES, quotationDecisionSchema, quotationInputSchema, type QuotationInput } from "@/lib/validation/quotation";
import { quotationNumber, quotationEffectiveStatus } from "@/server/documents/snapshot";
import { loadBusiness, loadDocSettings, loadQuotationRow, quotationDocument, type QuotationRow } from "@/server/documents/load";
import type { QuotationDocument, QuotationStatus } from "@/server/documents/types";

/** Quotations (invoices.read / invoices.write). Editable until accepted; converting creates a normal order. */

function assertRead(ctx: BusinessContext) {
  if (!can(ctx, "invoices.read")) throw new AppError("forbidden");
}

function assertWrite(ctx: BusinessContext) {
  if (!can(ctx, "invoices.write")) throw new AppError("forbidden");
}

export interface QuotationListRow {
  id: string;
  quotationNumber: string;
  customerName: string | null;
  status: QuotationStatus;
  validUntil: string | null;
  totalMinor: number;
  createdAt: Date;
}

export async function listQuotations(ctx: BusinessContext, f: { q?: string; status?: string; page?: string | number }): Promise<Page<QuotationListRow>> {
  assertRead(ctx);
  const { page, limit, offset } = pageParams(f.page, 25);
  const today = businessToday(ctx);
  return tenantTx(ctx, async (tx) => {
    const q = f.q?.trim();
    const conditions = [
      tx`business_id = ${ctx.business.id}`,
      ...(q ? [tx`(quotation_number ilike ${likePattern(q)} or customer_name ilike ${likePattern(q)} or customer_phone ilike ${likePattern(q.replace(/\s/g, ""))})`] : []),
    ];
    switch (f.status) {
      case "expired":
        conditions.push(tx`(status = 'expired' or (status in ('draft', 'sent') and valid_until < ${today}))`);
        break;
      case "draft":
      case "sent":
        conditions.push(tx`status = ${f.status} and (valid_until is null or valid_until >= ${today})`);
        break;
      case "accepted":
      case "declined":
      case "converted":
        conditions.push(tx`status = ${f.status}`);
        break;
    }
    const where = conditions.reduce((acc, c, i) => (i === 0 ? tx`${c}` : tx`${acc} and ${c}`));
    const [{ count } = { count: 0 }] = await tx<{ count: number }[]>`select count(*)::int as count from app.quotations where ${where}`;
    const rows = await tx<QuotationListRow[]>`
      select id, quotation_number, customer_name, status, valid_until, total_minor, created_at
      from app.quotations where ${where}
      order by created_at desc limit ${limit} offset ${offset}`;
    return toPage(
      rows.map((r) => ({ ...r, status: quotationEffectiveStatus(r.status, r.validUntil, today) })),
      count,
      page,
      limit,
    );
  });
}

export interface QuotationDetail {
  row: QuotationRow;
  status: QuotationStatus;
  document: QuotationDocument;
  convertedOrderNumber: string | null;
  publicUrl: string | null;
  showQr: boolean;
}

export async function getQuotation(ctx: BusinessContext, id: string): Promise<QuotationDetail | null> {
  assertRead(ctx);
  if (!isUuid(id)) return null;
  return tenantTx(ctx, async (tx) => {
    const row = await loadQuotationRow(tx, ctx.business.id, id, ctx.business.timezone);
    if (!row) return null;
    const business = await loadBusiness(tx, ctx.business.id);
    if (!business) return null;
    const settings = await loadDocSettings(tx, ctx.business.id);
    const document = quotationDocument(row, business, settings, ctx.entitlements, businessToday(ctx));
    const [order] = row.convertedOrderId
      ? await tx<{ orderNumber: string }[]>`select order_number from app.orders where id = ${row.convertedOrderId} and business_id = ${ctx.business.id}`
      : [];
    const publicUrl = await currentLink(tx, ctx.business.id, "quotation", id);
    return { row, status: document.status, document, convertedOrderNumber: order?.orderNumber ?? null, publicUrl, showQr: settings.showQr };
  });
}

function parseInput(ctx: BusinessContext, raw: unknown): QuotationInput {
  const parsed = quotationInputSchema(ctx.business.currency).safeParse(raw);
  if (!parsed.success) throw new AppError("validation", "quotation", { fieldErrors: fieldErrors(parsed.error) });
  return parsed.data;
}

function amountsOf(input: QuotationInput) {
  return calculateOrderAmounts({
    items: input.items.map((i) => ({ quantity: i.quantity, unitPriceMinor: i.unitPrice ?? 0, unitCostMinor: null })),
    discountMinor: input.discount ?? 0,
    deliveryFeeMinor: input.deliveryFee ?? 0,
  });
}

async function checkReferences(tx: Tx, ctx: BusinessContext, input: QuotationInput): Promise<void> {
  if (input.customerId) {
    const [c] = await tx`select 1 from app.customers where id = ${input.customerId} and business_id = ${ctx.business.id} and deleted_at is null`;
    if (!c) throw new AppError("not_found", "customer");
  }
  const productIds = [...new Set(input.items.map((i) => i.productId).filter((x): x is string => !!x))];
  if (productIds.length) {
    const found = await tx<{ id: string }[]>`
      select id from app.products where business_id = ${ctx.business.id} and id = any(${productIds}::uuid[]) and deleted_at is null`;
    if (found.length !== productIds.length) throw new AppError("not_found", "product");
  }
}

async function writeItems(tx: Tx, ctx: BusinessContext, quotationId: string, input: QuotationInput, lines: { lineSubtotalMinor: number }[]) {
  const values = input.items.map((it, i) => ({
    business_id: ctx.business.id,
    quotation_id: quotationId,
    product_id: it.productId,
    name: it.name,
    quantity: it.quantity,
    unit_price_minor: it.unitPrice ?? 0,
    line_subtotal_minor: lines[i]!.lineSubtotalMinor,
    sort: i,
  }));
  await tx`insert into app.quotation_items ${tx(values)}`;
}

export async function createQuotation(ctx: BusinessContext, raw: unknown): Promise<{ id: string; quotationNumber: string }> {
  assertWrite(ctx);
  const input = parseInput(ctx, raw);
  const amounts = amountsOf(input);
  return tenantTx(ctx, async (tx) => {
    await checkReferences(tx, ctx, input);
    const year = Number(businessToday(ctx).slice(0, 4));
    const [{ nextCounter: seq } = { nextCounter: 0 }] = await tx<{ nextCounter: number }[]>`
      select app.next_counter(${ctx.business.id}, 'quotation', ${year}) as next_counter`;
    const number = quotationNumber(year, seq);
    const [row] = await tx<{ id: string }[]>`
      insert into app.quotations (business_id, quotation_number, customer_id, customer_name, customer_phone, status, valid_until, notes,
                                  subtotal_minor, discount_minor, delivery_fee_minor, total_minor, created_by)
      values (${ctx.business.id}, ${number}, ${input.customerId}, ${input.customerName}, ${input.customerPhone}, 'draft',
              ${input.validUntil}, ${input.notes}, ${amounts.subtotalMinor}, ${amounts.discountMinor}, ${amounts.deliveryFeeMinor},
              ${amounts.totalMinor}, ${ctx.userId})
      returning id`;
    if (!row) throw new AppError("unknown");
    await writeItems(tx, ctx, row.id, input, amounts.lines);
    await audit(tx, ctx, "quotation.created", "quotation", row.id, { quotationNumber: number, totalMinor: amounts.totalMinor });
    return { id: row.id, quotationNumber: number };
  });
}

export async function updateQuotation(ctx: BusinessContext, id: string, raw: unknown): Promise<void> {
  assertWrite(ctx);
  if (!isUuid(id)) throw new AppError("not_found");
  const input = parseInput(ctx, raw);
  const amounts = amountsOf(input);
  await tenantTx(ctx, async (tx) => {
    const [q] = await tx<{ status: QuotationStatus }[]>`
      select status from app.quotations where id = ${id} and business_id = ${ctx.business.id} for update`;
    if (!q) throw new AppError("not_found");
    if (!(EDITABLE_QUOTATION_STATUSES as readonly string[]).includes(q.status)) throw new AppError("invalid_state");
    await checkReferences(tx, ctx, input);
    // A revised declined quote goes back to "sent" so the customer can answer again.
    const reopen = q.status === "declined";
    await tx`update app.quotations set
        customer_id = ${input.customerId}, customer_name = ${input.customerName}, customer_phone = ${input.customerPhone},
        valid_until = ${input.validUntil}, notes = ${input.notes},
        subtotal_minor = ${amounts.subtotalMinor}, discount_minor = ${amounts.discountMinor},
        delivery_fee_minor = ${amounts.deliveryFeeMinor}, total_minor = ${amounts.totalMinor},
        status = case when ${reopen} then 'sent' else status end,
        decided_at = case when ${reopen} then null else decided_at end,
        decided_via = case when ${reopen} then null else decided_via end
      where id = ${id} and business_id = ${ctx.business.id}`;
    await tx`delete from app.quotation_items where quotation_id = ${id} and business_id = ${ctx.business.id}`;
    await writeItems(tx, ctx, id, input, amounts.lines);
    await audit(tx, ctx, "quotation.updated", "quotation", id, { totalMinor: amounts.totalMinor });
  });
}

export async function markQuotationSent(ctx: BusinessContext, id: string): Promise<void> {
  assertWrite(ctx);
  if (!isUuid(id)) throw new AppError("not_found");
  await tenantTx(ctx, async (tx) => {
    const rows = await tx`update app.quotations set status = 'sent', sent_at = coalesce(sent_at, now())
      where id = ${id} and business_id = ${ctx.business.id} and status = 'draft' returning id`;
    if (rows.length === 0) throw new AppError("invalid_state");
    await audit(tx, ctx, "quotation.sent", "quotation", id);
  });
}

/** The merchant records the customer's answer (given on WhatsApp or by phone). */
export async function recordQuotationDecision(ctx: BusinessContext, id: string, rawDecision: unknown): Promise<void> {
  assertWrite(ctx);
  if (!isUuid(id)) throw new AppError("not_found");
  const parsed = quotationDecisionSchema.safeParse(rawDecision);
  if (!parsed.success) throw new AppError("validation");
  await tenantTx(ctx, async (tx) => {
    const rows = await tx`update app.quotations set status = ${parsed.data}, decided_at = now(), decided_via = 'merchant'
      where id = ${id} and business_id = ${ctx.business.id} and status in ('draft', 'sent') returning id`;
    if (rows.length === 0) throw new AppError("invalid_state");
    await audit(tx, ctx, `quotation.${parsed.data}`, "quotation", id);
  });
}

/**
 * Creates an order from the quotation (same items and amounts, status "pending") through the orders
 * service, then links both. The quotation id is the order's idempotency key, so a retry after a partial
 * failure finds the same order instead of creating a second one.
 */
export async function convertQuotation(ctx: BusinessContext, id: string): Promise<{ orderId: string; orderNumber: string }> {
  assertWrite(ctx);
  if (!can(ctx, "orders.write")) throw new AppError("forbidden");
  if (!isUuid(id)) throw new AppError("not_found");
  const q = await tenantTx(ctx, (tx) => loadQuotationRow(tx, ctx.business.id, id, ctx.business.timezone));
  if (!q) throw new AppError("not_found");
  if (q.status === "converted" || q.status === "declined") throw new AppError("invalid_state");
  const currency = ctx.business.currency;
  const customerExists = q.customerId
    ? (await tenantTx(ctx, (tx) => tx`select 1 from app.customers where id = ${q.customerId} and business_id = ${ctx.business.id} and deleted_at is null`)).length > 0
    : false;
  const order = await createOrder(ctx, {
    clientRequestId: q.id,
    status: "pending",
    customerId: customerExists ? q.customerId : null,
    customerName: q.customerName,
    customerPhone: q.customerPhone,
    orderDate: businessToday(ctx),
    fulfillment: q.deliveryFeeMinor > 0 ? "delivery" : "none",
    customerNotes: q.notes,
    items: q.items.map((i) => ({
      productId: i.productId,
      variantId: null,
      name: i.name,
      options: null,
      quantity: i.quantity,
      unitPrice: toDecimalString(i.unitPriceMinor, currency),
      unitCost: null,
    })),
    discount: q.discountMinor ? toDecimalString(q.discountMinor, currency) : null,
    deliveryFee: q.deliveryFeeMinor ? toDecimalString(q.deliveryFeeMinor, currency) : null,
  });
  await tenantTx(ctx, async (tx) => {
    const [locked] = await tx<{ status: QuotationStatus }[]>`
      select status from app.quotations where id = ${id} and business_id = ${ctx.business.id} for update`;
    if (!locked) throw new AppError("not_found");
    await tx`update app.orders set quotation_id = ${id} where id = ${order.id} and business_id = ${ctx.business.id}`;
    if (locked.status !== "converted") {
      await tx`update app.quotations set status = 'converted', converted_order_id = ${order.id},
          decided_at = coalesce(decided_at, now()), decided_via = coalesce(decided_via, 'merchant')
        where id = ${id} and business_id = ${ctx.business.id}`;
      await audit(tx, ctx, "quotation.converted", "quotation", id, { orderId: order.id, orderNumber: order.orderNumber });
    }
  });
  return { orderId: order.id, orderNumber: order.orderNumber };
}

export interface QuoteProductOption {
  id: string;
  name: string;
  priceMinor: number;
}

/** Active catalogue products for the quotation form (empty for roles that cannot see products). */
export async function listQuoteProducts(ctx: BusinessContext): Promise<QuoteProductOption[]> {
  if (!can(ctx, "products.read")) return [];
  const english = ctx.profile.locale === "en";
  return tenantTx(ctx, (tx) => tx<QuoteProductOption[]>`
    select id, ${english ? tx`coalesce(nullif(name_en, ''), name_ar)` : tx`name_ar`} as name, price_minor
    from app.products where business_id = ${ctx.business.id} and deleted_at is null and is_active
    order by name_ar limit 500`);
}
