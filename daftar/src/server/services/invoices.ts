import "server-only";
import type { Tx } from "@/server/db";
import { isUuid } from "@/server/db";
import { AppError } from "@/server/errors";
import { can, tenantTx, type BusinessContext } from "@/server/context";
import { audit, businessToday, likePattern, pageParams, toPage, type Page } from "./common";
import { ensureLinkTx, currentLink } from "./public-pages";
import type { PaymentStatus } from "@/lib/finance";
import { voidReasonSchema } from "@/lib/validation/invoice";
import { buildInvoiceSnapshot, invoiceDisplayStatus, invoiceNumber, type InvoiceDisplayStatus, type SnapshotOrder } from "@/server/documents/snapshot";
import { docBusiness, effectiveTheme, loadBusiness, loadDocSettings } from "@/server/documents/load";
import type { InvoiceSnapshot } from "@/server/documents/types";

/**
 * Invoices are issued from an order and keep an immutable snapshot (DB trigger). Corrections are
 * "void + issue a new one". The stored status is issued/void; "paid" is derived from the order.
 */

function assertRead(ctx: BusinessContext) {
  if (!can(ctx, "invoices.read")) throw new AppError("forbidden");
}

function assertWrite(ctx: BusinessContext) {
  if (!can(ctx, "invoices.write")) throw new AppError("forbidden");
}

export interface InvoiceListRow {
  id: string;
  invoiceNumber: string;
  status: "issued" | "void";
  displayStatus: InvoiceDisplayStatus;
  issueDate: string;
  totalMinor: number;
  orderId: string;
  orderNumber: string | null;
  customerName: string | null;
  currency: string;
}

export interface InvoiceFilters {
  q?: string;
  status?: string;
  page?: string | number;
}

export async function listInvoices(ctx: BusinessContext, f: InvoiceFilters): Promise<Page<InvoiceListRow>> {
  assertRead(ctx);
  const { page, limit, offset } = pageParams(f.page, 25);
  return tenantTx(ctx, async (tx) => {
    const q = f.q?.trim();
    const conditions = [
      tx`i.business_id = ${ctx.business.id}`,
      ...(q
        ? [
            tx`(i.invoice_number ilike ${likePattern(q)} or i.snapshot -> 'order' ->> 'number' ilike ${likePattern(q)}
               or i.snapshot -> 'customer' ->> 'name' ilike ${likePattern(q)})`,
          ]
        : []),
      ...(f.status === "void" ? [tx`i.status = 'void'`] : []),
      ...(f.status === "paid" ? [tx`i.status = 'issued' and o.payment_status in ('paid', 'overpaid')`] : []),
      ...(f.status === "issued" ? [tx`i.status = 'issued' and coalesce(o.payment_status, 'unpaid') not in ('paid', 'overpaid')`] : []),
    ];
    const where = conditions.reduce((acc, c, i) => (i === 0 ? tx`${c}` : tx`${acc} and ${c}`));
    const [{ count } = { count: 0 }] = await tx<{ count: number }[]>`
      select count(*)::int as count from app.invoices i left join app.orders o on o.id = i.order_id where ${where}`;
    const rows = await tx<(Omit<InvoiceListRow, "displayStatus"> & { paymentStatus: string | null })[]>`
      select i.id, i.invoice_number, i.status, i.issue_date, i.total_minor, i.order_id,
             i.snapshot -> 'order' ->> 'number' as order_number, i.snapshot -> 'customer' ->> 'name' as customer_name,
             i.snapshot ->> 'currency' as currency, o.payment_status
      from app.invoices i left join app.orders o on o.id = i.order_id
      where ${where}
      order by i.created_at desc
      limit ${limit} offset ${offset}`;
    return toPage(
      rows.map(({ paymentStatus, ...r }) => ({ ...r, displayStatus: invoiceDisplayStatus(r.status, paymentStatus) })),
      count,
      page,
      limit,
    );
  });
}

export interface InvoiceDetail {
  id: string;
  invoiceNumber: string;
  status: "issued" | "void";
  displayStatus: InvoiceDisplayStatus;
  issueDate: string;
  orderId: string;
  snapshot: InvoiceSnapshot;
  voidReason: string | null;
  voidedAt: Date | null;
  createdAt: Date;
  /** Live order data used for sharing (E.164 phone for wa.me, customer's language). */
  customerPhone: string | null;
  customerLanguage: "ar" | "en" | null;
  orderPaymentStatus: PaymentStatus | null;
  /** Newer issued invoice for the same order (after a re-issue). */
  replacement: { id: string; invoiceNumber: string } | null;
  /** Current displayable public link, if any (never created on view). */
  publicUrl: string | null;
}

export async function getInvoice(ctx: BusinessContext, id: string): Promise<InvoiceDetail | null> {
  assertRead(ctx);
  if (!isUuid(id)) return null;
  return tenantTx(ctx, async (tx) => {
    const [inv] = await tx<Omit<InvoiceDetail, "displayStatus" | "replacement" | "publicUrl">[]>`
      select i.id, i.invoice_number, i.status, i.issue_date, i.order_id, i.snapshot, i.void_reason, i.voided_at, i.created_at,
             o.customer_phone, c.preferred_language as customer_language, o.payment_status as order_payment_status
      from app.invoices i
      left join app.orders o on o.id = i.order_id
      left join app.customers c on c.id = o.customer_id
      where i.id = ${id} and i.business_id = ${ctx.business.id}`;
    if (!inv) return null;
    const [replacement] =
      inv.status === "void"
        ? await tx<{ id: string; invoiceNumber: string }[]>`
            select id, invoice_number from app.invoices
            where business_id = ${ctx.business.id} and order_id = ${inv.orderId} and status = 'issued' and created_at > ${inv.createdAt}
            order by created_at desc limit 1`
        : [];
    const publicUrl = inv.status === "issued" ? await currentLink(tx, ctx.business.id, "invoice", inv.id) : null;
    return {
      ...inv,
      displayStatus: invoiceDisplayStatus(inv.status, inv.orderPaymentStatus),
      replacement: replacement ?? null,
      publicUrl,
    };
  });
}

interface OrderForInvoice extends Omit<SnapshotOrder, "items"> {
  id: string;
  status: string;
}

async function issueTx(tx: Tx, ctx: BusinessContext, orderId: string): Promise<{ id: string; invoiceNumber: string }> {
  const [o] = await tx<OrderForInvoice[]>`
    select id, status, order_number, order_date, delivery_date, delivery_slot, fulfillment, delivery_address,
           customer_name, customer_phone, payment_link, subtotal_minor, discount_minor, delivery_fee_minor, tax_minor,
           total_minor, paid_minor, refunded_minor, outstanding_minor, payment_status
    from app.orders where id = ${orderId} and business_id = ${ctx.business.id} and deleted_at is null for update`;
  if (!o) throw new AppError("not_found");
  if (o.status === "draft" || o.status === "cancelled") throw new AppError("invalid_state");
  const [existing] = await tx<{ id: string }[]>`
    select id from app.invoices where business_id = ${ctx.business.id} and order_id = ${orderId} and status = 'issued' limit 1`;
  if (existing) throw new AppError("conflict", "order already has an issued invoice", { invoiceId: existing.id });
  const items = await tx<SnapshotOrder["items"]>`
    select name, options, quantity, unit_price_minor, line_subtotal_minor from app.order_items
    where order_id = ${orderId} and business_id = ${ctx.business.id} order by sort`;
  const business = await loadBusiness(tx, ctx.business.id);
  if (!business) throw new AppError("not_found");
  const settings = await loadDocSettings(tx, ctx.business.id);
  const issueDate = businessToday(ctx);
  const year = Number(issueDate.slice(0, 4));
  const [{ nextCounter: seq } = { nextCounter: 0 }] = await tx<{ nextCounter: number }[]>`
    select app.next_counter(${ctx.business.id}, 'invoice', ${year}) as next_counter`;
  const number = invoiceNumber(settings.prefix, year, seq);
  const snapshot = buildInvoiceSnapshot({
    number,
    issueDate,
    currency: business.currency,
    business: docBusiness(business, ctx.entitlements),
    order: { ...o, items },
    settings: { ...settings, theme: effectiveTheme(settings.theme, ctx.entitlements) },
  });
  const [row] = await tx<{ id: string }[]>`
    insert into app.invoices (business_id, order_id, invoice_number, status, issue_date, due_date, language, theme, snapshot, total_minor, created_by)
    values (${ctx.business.id}, ${orderId}, ${number}, 'issued', ${issueDate}, ${snapshot.dueDate}, ${snapshot.language},
            ${snapshot.theme}, ${tx.json(snapshot as never)}, ${Math.max(0, snapshot.amounts.totalMinor)}, ${ctx.userId})
    returning id`;
  if (!row) throw new AppError("unknown");
  // The printed QR code points at the customer link, so one exists from the start when QR is on.
  if (settings.showQr) await ensureLinkTx(tx, ctx, "invoice", row.id);
  await audit(tx, ctx, "invoice.issued", "invoice", row.id, { invoiceNumber: number, orderId, totalMinor: snapshot.amounts.totalMinor });
  return { id: row.id, invoiceNumber: number };
}

export async function issueInvoice(ctx: BusinessContext, orderId: string): Promise<{ id: string; invoiceNumber: string }> {
  assertWrite(ctx);
  if (!isUuid(orderId)) throw new AppError("not_found");
  return tenantTx(ctx, (tx) => issueTx(tx, ctx, orderId));
}

function parseReason(raw: unknown): string {
  const parsed = voidReasonSchema.safeParse(raw);
  if (!parsed.success) throw new AppError("validation", "reason", { fieldErrors: { reason: parsed.error.issues[0]?.message ?? "requiredField" } });
  return parsed.data;
}

async function voidTx(tx: Tx, ctx: BusinessContext, id: string, reason: string): Promise<{ orderId: string; invoiceNumber: string }> {
  const [inv] = await tx<{ orderId: string; invoiceNumber: string; status: string }[]>`
    select order_id, invoice_number, status from app.invoices where id = ${id} and business_id = ${ctx.business.id} for update`;
  if (!inv) throw new AppError("not_found");
  if (inv.status !== "issued") throw new AppError("invalid_state");
  await tx`update app.invoices set status = 'void', void_reason = ${reason}, voided_at = now() where id = ${id} and business_id = ${ctx.business.id}`;
  await audit(tx, ctx, "invoice.voided", "invoice", id, { invoiceNumber: inv.invoiceNumber, reason });
  return inv;
}

export async function voidInvoice(ctx: BusinessContext, id: string, rawReason: unknown): Promise<void> {
  assertWrite(ctx);
  if (!isUuid(id)) throw new AppError("not_found");
  const reason = parseReason(rawReason);
  await tenantTx(ctx, (tx) => voidTx(tx, ctx, id, reason));
}

/** Void + issue a new invoice from the order's current details, in one transaction. */
export async function reissueInvoice(ctx: BusinessContext, id: string, rawReason: unknown): Promise<{ id: string; invoiceNumber: string }> {
  assertWrite(ctx);
  if (!isUuid(id)) throw new AppError("not_found");
  const reason = parseReason(rawReason);
  return tenantTx(ctx, async (tx) => {
    const old = await voidTx(tx, ctx, id, reason);
    return issueTx(tx, ctx, old.orderId);
  });
}

export interface InvoiceableOrder {
  id: string;
  orderNumber: string;
  customerName: string | null;
  orderDate: string;
  totalMinor: number;
  status: string;
  invoiceId: string | null;
}

/** Orders for the "issue invoice" picker: newest first, with their current invoice if any. */
export async function listInvoiceableOrders(ctx: BusinessContext, query: string): Promise<InvoiceableOrder[]> {
  assertWrite(ctx);
  if (!can(ctx, "orders.read")) throw new AppError("forbidden");
  const q = query.trim().slice(0, 80);
  return tenantTx(ctx, (tx) => tx<InvoiceableOrder[]>`
    select o.id, o.order_number, o.customer_name, o.order_date, o.total_minor, o.status,
           (select i.id from app.invoices i where i.order_id = o.id and i.business_id = o.business_id and i.status = 'issued'
            order by i.created_at desc limit 1) as invoice_id
    from app.orders o
    where o.business_id = ${ctx.business.id} and o.deleted_at is null and o.status not in ('draft', 'cancelled')
      ${q ? tx`and (o.order_number ilike ${likePattern(q)} or o.customer_name ilike ${likePattern(q)})` : tx``}
    order by o.created_at desc
    limit 20`);
}
