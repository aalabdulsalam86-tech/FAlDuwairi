import "server-only";
import { createHmac, randomUUID } from "node:crypto";
import arQuotations from "@messages/ar/quotations.json";
import enQuotations from "@messages/en/quotations.json";
import { env } from "@/server/env";
import { isUuid, withSystem, type Tx } from "@/server/db";
import { AppError } from "@/server/errors";
import { can, tenantTx, type BusinessContext } from "@/server/context";
import { todayInZone } from "@/lib/finance/period";
import type { OrderStatus, PaymentStatus } from "@/lib/finance";
import { audit, hashToken } from "./common";
import { invoiceDisplayStatus, quotationEffectiveStatus, quotationOpenForDecision } from "@/server/documents/snapshot";
import {
  businessEntitlements,
  loadBusiness,
  loadDocSettings,
  loadQuotationRow,
  quotationDocument,
  type BusinessRow,
} from "@/server/documents/load";
import type { InvoiceSnapshot, QuotationDocument, QuotationStatus } from "@/server/documents/types";

/**
 * Public customer links (invoice, order tracking, quotation).
 *
 * Only the SHA-256 hash of a token is stored. Tokens are derived as HMAC(server key, type:row id), so the
 * server can show an existing link again without storing it; if the key changes, older links keep
 * working (their hash is stored) but can no longer be displayed, and a new link is created when needed.
 * Public pages resolve a token with app.resolve_public_token() inside withSystem and then load only what
 * the customer needs, filtered by the resolved business id.
 */

export type PublicResource = "invoice" | "order" | "quotation";
export const PUBLIC_RESOURCES: readonly PublicResource[] = ["invoice", "order", "quotation"];
export const LINK_EXPIRY_DAYS = [7, 30, 90] as const;

const PATHS: Record<PublicResource, string> = { invoice: "invoice", order: "order", quotation: "quote" };
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

function linkKey(): string {
  const e = env();
  // A dedicated secret is preferred; the service-role key (server-only, domain-separated below) is the fallback.
  const key = e.PUBLIC_LINK_SECRET ?? e.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("PUBLIC_LINK_SECRET (or SUPABASE_SERVICE_ROLE_KEY) is not configured");
  return key;
}

export function deriveToken(type: PublicResource, linkId: string, key: string = linkKey()): string {
  return createHmac("sha256", `daftar-public-link:${key}`).update(`${type}:${linkId}`).digest("base64url");
}

export function isTokenShape(token: unknown): token is string {
  return typeof token === "string" && TOKEN_RE.test(token);
}

export function publicUrl(type: PublicResource, token: string): string {
  return `${env().NEXT_PUBLIC_APP_URL.replace(/\/+$/, "")}/${PATHS[type]}/${token}`;
}

// ---------------------------------------------------------------------------
// Merchant side (signed in)
// ---------------------------------------------------------------------------

function assertCanManage(ctx: BusinessContext, type: PublicResource): void {
  const ok = type === "order" ? can(ctx, "orders.write") && can(ctx, "invoices.write") : can(ctx, "invoices.write");
  if (!ok) throw new AppError("forbidden");
}

function canList(ctx: BusinessContext, type: PublicResource): boolean {
  return can(ctx, "invoices.read") && (type !== "order" || can(ctx, "orders.read"));
}

/** The resource must belong to the business and be in a state that can be shared. */
async function assertShareable(tx: Tx, ctx: BusinessContext, type: PublicResource, resourceId: string): Promise<void> {
  let ok = false;
  if (type === "invoice") {
    const [r] = await tx<{ status: string }[]>`select status from app.invoices where id = ${resourceId} and business_id = ${ctx.business.id}`;
    ok = r?.status === "issued";
  } else if (type === "quotation") {
    const [r] = await tx<{ status: string }[]>`select status from app.quotations where id = ${resourceId} and business_id = ${ctx.business.id}`;
    ok = Boolean(r);
  } else {
    const [r] = await tx<{ status: string }[]>`
      select status from app.orders where id = ${resourceId} and business_id = ${ctx.business.id} and deleted_at is null`;
    ok = Boolean(r) && r!.status !== "draft";
  }
  if (!ok) throw new AppError("not_found");
}

/** An existing, displayable, not-soon-expiring link for the resource, or null. Never creates one. */
export async function currentLink(tx: Tx, businessId: string, type: PublicResource, resourceId: string): Promise<string | null> {
  const rows = await tx<{ id: string; tokenHash: string }[]>`
    select id, token_hash from app.public_access_tokens
    where business_id = ${businessId} and resource_type = ${type} and resource_id = ${resourceId}
      and revoked_at is null and (expires_at is null or expires_at > now() + interval '1 day')
    order by created_at desc limit 10`;
  const key = linkKey();
  for (const r of rows) {
    const token = deriveToken(type, r.id, key);
    if (hashToken(token) === r.tokenHash) return publicUrl(type, token);
  }
  return null;
}

async function insertLink(
  tx: Tx,
  ctx: BusinessContext,
  type: PublicResource,
  resourceId: string,
  expiresInDays: number | null,
): Promise<{ id: string; url: string }> {
  const id = randomUUID();
  const token = deriveToken(type, id);
  const expiresAt = expiresInDays ? new Date(Date.now() + expiresInDays * 86_400_000) : null;
  await tx`insert into app.public_access_tokens (id, business_id, resource_type, resource_id, token_hash, expires_at, created_by)
    values (${id}, ${ctx.business.id}, ${type}, ${resourceId}, ${hashToken(token)}, ${expiresAt}, ${ctx.userId})`;
  if (type === "quotation") {
    await tx`update app.quotations set status = 'sent', sent_at = coalesce(sent_at, now())
      where id = ${resourceId} and business_id = ${ctx.business.id} and status = 'draft'`;
  }
  await audit(tx, ctx, "public_link.created", type, resourceId, { linkId: id, expiresInDays });
  return { id, url: publicUrl(type, token) };
}

/** Existing link or a new one (no expiry). Runs inside the caller's tenant transaction. */
export async function ensureLinkTx(tx: Tx, ctx: BusinessContext, type: PublicResource, resourceId: string): Promise<string> {
  return (await currentLink(tx, ctx.business.id, type, resourceId)) ?? (await insertLink(tx, ctx, type, resourceId, null)).url;
}

export async function createPublicLink(
  ctx: BusinessContext,
  type: PublicResource,
  resourceId: string,
  expiresInDays: number | null,
): Promise<{ id: string; url: string }> {
  if (!isUuid(resourceId)) throw new AppError("not_found");
  assertCanManage(ctx, type);
  if (expiresInDays !== null && !(LINK_EXPIRY_DAYS as readonly number[]).includes(expiresInDays)) throw new AppError("validation");
  return tenantTx(ctx, async (tx) => {
    await assertShareable(tx, ctx, type, resourceId);
    return insertLink(tx, ctx, type, resourceId, expiresInDays);
  });
}

/** The link to put in a WhatsApp message: reuses the current one, creates one only when there is none. */
export async function ensurePublicLink(ctx: BusinessContext, type: PublicResource, resourceId: string): Promise<string> {
  if (!isUuid(resourceId)) throw new AppError("not_found");
  assertCanManage(ctx, type);
  return tenantTx(ctx, async (tx) => {
    await assertShareable(tx, ctx, type, resourceId);
    return ensureLinkTx(tx, ctx, type, resourceId);
  });
}

export interface PublicLinkRow {
  id: string;
  createdAt: Date;
  expiresAt: Date | null;
  lastAccessedAt: Date | null;
  /** null when the link can no longer be displayed (server key changed). */
  url: string | null;
}

export async function listPublicLinks(ctx: BusinessContext, type: PublicResource, resourceId: string): Promise<PublicLinkRow[]> {
  if (!isUuid(resourceId) || !canList(ctx, type)) return [];
  const rows = await tenantTx(ctx, (tx) =>
    tx<{ id: string; tokenHash: string; createdAt: Date; expiresAt: Date | null; lastAccessedAt: Date | null }[]>`
      select id, token_hash, created_at, expires_at, last_accessed_at from app.public_access_tokens
      where business_id = ${ctx.business.id} and resource_type = ${type} and resource_id = ${resourceId}
        and revoked_at is null and (expires_at is null or expires_at > now())
      order by created_at desc limit 20`,
  );
  const key = linkKey();
  return rows.map((r) => {
    const token = deriveToken(type, r.id, key);
    return {
      id: r.id,
      createdAt: r.createdAt,
      expiresAt: r.expiresAt,
      lastAccessedAt: r.lastAccessedAt,
      url: hashToken(token) === r.tokenHash ? publicUrl(type, token) : null,
    };
  });
}

export async function revokePublicLink(ctx: BusinessContext, type: PublicResource, linkId: string): Promise<void> {
  if (!isUuid(linkId)) throw new AppError("not_found");
  assertCanManage(ctx, type);
  await tenantTx(ctx, async (tx) => {
    const [row] = await tx<{ resourceId: string }[]>`
      update app.public_access_tokens set revoked_at = now()
      where id = ${linkId} and business_id = ${ctx.business.id} and resource_type = ${type} and revoked_at is null
      returning resource_id`;
    if (!row) throw new AppError("not_found");
    await audit(tx, ctx, "public_link.revoked", type, row.resourceId, { linkId });
  });
}

/** Existing customer links for an order page's WhatsApp messages (never creates links on page view). */
export async function getOrderShareLinks(ctx: BusinessContext, orderId: string): Promise<{ trackingLink: string | null; invoiceLink: string | null; invoiceId: string | null }> {
  if (!isUuid(orderId) || !can(ctx, "invoices.read")) return { trackingLink: null, invoiceLink: null, invoiceId: null };
  return tenantTx(ctx, async (tx) => {
    const trackingLink = can(ctx, "orders.read") ? await currentLink(tx, ctx.business.id, "order", orderId) : null;
    const [inv] = await tx<{ id: string }[]>`
      select id from app.invoices where order_id = ${orderId} and business_id = ${ctx.business.id} and status = 'issued'
      order by created_at desc limit 1`;
    const invoiceLink = inv ? await currentLink(tx, ctx.business.id, "invoice", inv.id) : null;
    return { trackingLink, invoiceLink, invoiceId: inv?.id ?? null };
  });
}

// ---------------------------------------------------------------------------
// Public side (no login). Callers rate-limit by IP before calling these.
// ---------------------------------------------------------------------------

async function resolveToken(tx: Tx, type: PublicResource, token: string): Promise<{ businessId: string; resourceId: string } | null> {
  if (!isTokenShape(token)) return null;
  const [row] = await tx<{ businessId: string; resourceId: string }[]>`
    select business_id, resource_id from app.resolve_public_token(${hashToken(token)}, ${type})`;
  return row ?? null;
}

export interface PublicBusiness {
  id: string;
  name: string;
  phone: string | null;
  instagram: string | null;
  status: "active" | "suspended";
  currency: string;
  timezone: string;
}

function publicBusiness(b: BusinessRow): PublicBusiness {
  return { id: b.id, name: b.name, phone: b.phone, instagram: b.instagram, status: b.status, currency: b.currency, timezone: b.timezone };
}

export interface PublicInvoice {
  business: PublicBusiness;
  snapshot: InvoiceSnapshot;
  voided: boolean;
  paid: boolean;
  url: string;
}

export async function getPublicInvoice(token: string): Promise<PublicInvoice | null> {
  if (!isTokenShape(token)) return null;
  return withSystem(async (tx) => {
    const ref = await resolveToken(tx, "invoice", token);
    if (!ref) return null;
    const b = await loadBusiness(tx, ref.businessId);
    if (!b) return null;
    const [inv] = await tx<{ status: string; snapshot: InvoiceSnapshot; paymentStatus: string | null }[]>`
      select i.status, i.snapshot, o.payment_status
      from app.invoices i left join app.orders o on o.id = i.order_id and o.business_id = i.business_id
      where i.id = ${ref.resourceId} and i.business_id = ${ref.businessId}`;
    if (!inv) return null;
    const display = invoiceDisplayStatus(inv.status, inv.paymentStatus);
    return { business: publicBusiness(b), snapshot: inv.snapshot, voided: display === "void", paid: display === "paid", url: publicUrl("invoice", token) };
  });
}

export interface PublicOrder {
  business: PublicBusiness;
  orderNumber: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  fulfillment: "delivery" | "pickup" | "none";
  orderDate: string;
  deliveryDate: string | null;
  deliverySlot: string | null;
  items: { name: string; options: string | null; quantity: number; unitPriceMinor: number; lineSubtotalMinor: number }[];
  subtotalMinor: number;
  discountMinor: number;
  deliveryFeeMinor: number;
  taxMinor: number;
  totalMinor: number;
  paidMinor: number;
  outstandingMinor: number;
  paymentLink: string | null;
  /** When each status was reached (no staff names, no notes). */
  history: { status: OrderStatus; at: Date }[];
}

export async function getPublicOrder(token: string): Promise<PublicOrder | null> {
  if (!isTokenShape(token)) return null;
  return withSystem(async (tx) => {
    const ref = await resolveToken(tx, "order", token);
    if (!ref) return null;
    const b = await loadBusiness(tx, ref.businessId);
    if (!b) return null;
    type Row = Omit<PublicOrder, "business" | "items" | "history"> & { refundedMinor: number };
    const [o] = await tx<Row[]>`
      select order_number, status, payment_status, fulfillment, order_date, delivery_date, delivery_slot,
             subtotal_minor, discount_minor, delivery_fee_minor, tax_minor, total_minor, paid_minor, refunded_minor,
             outstanding_minor, payment_link
      from app.orders
      where id = ${ref.resourceId} and business_id = ${ref.businessId} and deleted_at is null and status <> 'draft'`;
    if (!o) return null;
    const items = await tx<PublicOrder["items"]>`
      select name, options, quantity, unit_price_minor, line_subtotal_minor
      from app.order_items where order_id = ${ref.resourceId} and business_id = ${ref.businessId} order by sort`;
    const history = await tx<{ toStatus: OrderStatus; createdAt: Date }[]>`
      select to_status, created_at from app.order_status_history
      where order_id = ${ref.resourceId} and business_id = ${ref.businessId} order by created_at`;
    const { refundedMinor, ...rest } = o;
    return {
      ...rest,
      paidMinor: o.paidMinor - refundedMinor,
      paymentLink: o.outstandingMinor > 0 && o.status !== "cancelled" && o.status !== "returned" ? o.paymentLink : null,
      business: publicBusiness(b),
      items,
      history: history.map((h) => ({ status: h.toStatus, at: h.createdAt })),
    };
  });
}

export interface PublicQuotation {
  business: PublicBusiness;
  businessRow: BusinessRow;
  document: QuotationDocument;
  status: QuotationStatus;
  decidedAt: Date | null;
  canDecide: boolean;
  showQr: boolean;
  url: string;
}

export async function getPublicQuotation(token: string): Promise<PublicQuotation | null> {
  if (!isTokenShape(token)) return null;
  return withSystem(async (tx) => {
    const ref = await resolveToken(tx, "quotation", token);
    if (!ref) return null;
    const b = await loadBusiness(tx, ref.businessId);
    if (!b) return null;
    const q = await loadQuotationRow(tx, ref.businessId, ref.resourceId, b.timezone);
    if (!q) return null;
    const [settings, ent] = [await loadDocSettings(tx, b.id), await businessEntitlements(tx, b.id)];
    const document = quotationDocument(q, b, settings, ent, todayInZone(b.timezone));
    return {
      business: publicBusiness(b),
      businessRow: b,
      document,
      status: document.status,
      decidedAt: q.decidedAt,
      canDecide: b.status === "active" && quotationOpenForDecision(document.status),
      showQr: settings.showQr,
      url: publicUrl("quotation", token),
    };
  });
}

/** Records the customer's accept/decline from the public link (once), with an in-app notification. */
export async function decideQuotationPublic(token: string, decision: "accepted" | "declined"): Promise<QuotationStatus> {
  if (!isTokenShape(token)) throw new AppError("not_found");
  if (decision !== "accepted" && decision !== "declined") throw new AppError("validation");
  return withSystem(async (tx) => {
    const ref = await resolveToken(tx, "quotation", token);
    if (!ref) throw new AppError("not_found");
    const b = await loadBusiness(tx, ref.businessId);
    if (!b) throw new AppError("not_found");
    if (b.status !== "active") throw new AppError("invalid_state");
    const [q] = await tx<{ id: string; status: QuotationStatus; validUntil: string | null; quotationNumber: string }[]>`
      select id, status, valid_until, quotation_number from app.quotations
      where id = ${ref.resourceId} and business_id = ${ref.businessId} for update`;
    if (!q) throw new AppError("not_found");
    if (!quotationOpenForDecision(quotationEffectiveStatus(q.status, q.validUntil, todayInZone(b.timezone)))) {
      throw new AppError("invalid_state");
    }
    await tx`update app.quotations set status = ${decision}, decided_at = now(), decided_via = 'public_link'
      where id = ${q.id} and business_id = ${ref.businessId}`;
    await tx`insert into app.audit_logs (business_id, actor_id, action, entity_type, entity_id, data)
      values (${ref.businessId}, null, ${`quotation.${decision}_by_customer`}, 'quotation', ${q.id}, null)`;
    const fill = (s: string) => s.replace("{number}", q.quotationNumber);
    const accepted = decision === "accepted";
    await tx`insert into app.notifications (business_id, user_id, type, title_ar, title_en, body_ar, body_en, link, dedupe_key)
      values (${ref.businessId}, null, 'quotation_decision',
              ${fill(accepted ? arQuotations.notifications.acceptedTitle : arQuotations.notifications.declinedTitle)},
              ${fill(accepted ? enQuotations.notifications.acceptedTitle : enQuotations.notifications.declinedTitle)},
              ${accepted ? arQuotations.notifications.acceptedBody : arQuotations.notifications.declinedBody},
              ${accepted ? enQuotations.notifications.acceptedBody : enQuotations.notifications.declinedBody},
              ${`/app/quotations/${q.id}`}, ${`quotation:${q.id}:${decision}`})
      on conflict (business_id, dedupe_key) do nothing`;
    return decision;
  });
}
