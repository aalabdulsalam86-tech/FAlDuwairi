import "server-only";
import { randomUUID } from "node:crypto";
import type { ZodError } from "zod";
import type { Tx } from "@/server/db";
import { isUuid } from "@/server/db";
import { AppError } from "@/server/errors";
import { assertFeature, can, tenantTx, type BusinessContext } from "@/server/context";
import { hasFeature } from "@/lib/entitlements";
import { normalizeDigits } from "@/lib/money";
import { fieldErrors } from "@/lib/validation/common";
import {
  customerAddressSchema,
  customerInputSchema,
  customerSegments,
  isEmptyAddress,
  isSegment,
  MONEY_SEGMENTS,
  noteSchema,
  parseCustomerCsv,
  parseSegmentRules,
  segmentCutoffs,
  SEGMENTS,
  tagNameSchema,
  type CustomerInput,
  type ImportField,
  type Segment,
  type SegmentRules,
} from "@/lib/validation/customer";
import type { KuwaitAddress } from "@/lib/kuwait/areas";
import { audit, businessToday, likePattern, pageParams, toPage, type Page } from "./common";
import { canSeeMoney, elevated } from "./orders";

/*
 * Customers (mini CRM). Figures per customer are computed from orders, never stored:
 * - orders: every order except drafts and cancelled ones
 * - total spent: net sales of completed orders
 * - outstanding: open balances of live orders (same rule as the order form and payments)
 */

function assertRead(ctx: BusinessContext) {
  if (!can(ctx, "customers.read")) throw new AppError("forbidden");
}

function assertWrite(ctx: BusinessContext) {
  if (!can(ctx, "customers.write")) throw new AppError("forbidden");
}

function invalid(error: ZodError, what: string): never {
  throw new AppError("validation", what, { fieldErrors: fieldErrors(error) });
}

/** Per-customer order figures for one business (optionally one customer). */
function statsQuery(tx: Tx, businessId: string, customerId?: string) {
  return tx`
    select o.customer_id,
      count(*) filter (where o.status not in ('draft', 'cancelled'))::int as order_count,
      count(*) filter (where o.status = 'completed')::int as completed_count,
      coalesce(sum(o.net_sales_minor) filter (where o.status = 'completed'), 0)::bigint as total_spent_minor,
      coalesce(sum(o.outstanding_minor) filter (where o.status not in ('draft', 'cancelled', 'returned') and o.outstanding_minor > 0), 0)::bigint as outstanding_minor,
      min(o.order_date) filter (where o.status not in ('draft', 'cancelled')) as first_order_date,
      max(o.order_date) filter (where o.status not in ('draft', 'cancelled')) as last_order_date
    from app.orders o
    where o.business_id = ${businessId} and o.deleted_at is null and o.customer_id is not null
      ${customerId ? tx`and o.customer_id = ${customerId}` : tx``}
    group by o.customer_id`;
}

async function loadSegmentRules(tx: Tx, businessId: string): Promise<SegmentRules> {
  const [row] = await tx<{ segmentRules: unknown }[]>`select segment_rules from app.business_settings where business_id = ${businessId}`;
  return parseSegmentRules(row?.segmentRules);
}

/** Segments this user may filter by (plan feature + money visibility). */
export function availableSegments(ctx: BusinessContext): Segment[] {
  if (!hasFeature(ctx.entitlements, "segments")) return [];
  const money = canSeeMoney(ctx);
  return SEGMENTS.filter((s) => money || !MONEY_SEGMENTS.includes(s));
}

// ---------------------------------------------------------------------------
// List
// ---------------------------------------------------------------------------

export interface CustomerListRow {
  id: string;
  name: string;
  phone: string | null;
  whatsapp: string | null;
  instagram: string | null;
  email: string | null;
  createdAt: Date;
  orderCount: number;
  totalSpentMinor: number | null;
  outstandingMinor: number | null;
  firstOrderDate: string | null;
  lastOrderDate: string | null;
  tags: { id: string; name: string }[];
}

export const CUSTOMER_SORTS = ["recent", "name", "spent", "outstanding", "last_order"] as const;
export type CustomerSort = (typeof CUSTOMER_SORTS)[number];
const MONEY_SORTS: readonly CustomerSort[] = ["spent", "outstanding"];

const SORT_SQL: Record<CustomerSort, string> = {
  recent: "b.created_at desc, b.id",
  name: "lower(b.name) asc, b.id",
  spent: "b.total_spent_minor desc, lower(b.name) asc, b.id",
  outstanding: "b.outstanding_minor desc, lower(b.name) asc, b.id",
  last_order: "b.last_order_date desc nulls last, lower(b.name) asc, b.id",
};

export interface CustomerFilters {
  q?: string;
  segment?: string;
  tag?: string;
  sort?: string;
  page?: string | number;
}

/** Sorts this user may use (money sorts need money visibility). */
export function availableSorts(ctx: BusinessContext): CustomerSort[] {
  const money = canSeeMoney(ctx);
  return CUSTOMER_SORTS.filter((s) => money || !MONEY_SORTS.includes(s));
}

async function queryCustomers(
  tx: Tx,
  ctx: BusinessContext,
  f: CustomerFilters,
  window: { limit: number; offset: number },
): Promise<{ rows: CustomerListRow[]; total: number }> {
  const bid = ctx.business.id;
  const tz = ctx.business.timezone;
  const q = normalizeDigits(f.q ?? "").trim().slice(0, 100);
  const digits = q.replace(/\D/g, "");
  const handle = q.replace(/^@+/, "");
  const conds = [
    tx`c.business_id = ${bid}`,
    tx`c.deleted_at is null`,
    ...(q
      ? [
          tx`(c.name ilike ${likePattern(q)} or c.instagram ilike ${likePattern(handle || q)} or c.email ilike ${likePattern(q)}
             ${digits.length >= 3 ? tx`or c.phone like ${likePattern(digits)} or c.whatsapp like ${likePattern(digits)}` : tx``})`,
        ]
      : []),
    ...(f.tag && isUuid(f.tag)
      ? [tx`exists (select 1 from app.customer_tag_assignments ta where ta.customer_id = c.id and ta.tag_id = ${f.tag})`]
      : []),
  ];
  const where = conds.reduce((acc, c, i) => (i === 0 ? tx`${c}` : tx`${acc} and ${c}`));

  const segment = isSegment(f.segment) && availableSegments(ctx).includes(f.segment) ? f.segment : null;
  let segmentWhere = tx`true`;
  if (segment) {
    const rules = await loadSegmentRules(tx, bid);
    segmentWhere = segmentCondition(tx, segment, rules, businessToday(ctx));
  }
  const sortKey = (CUSTOMER_SORTS as readonly string[]).includes(f.sort ?? "") ? (f.sort as CustomerSort) : "recent";
  const sort = availableSorts(ctx).includes(sortKey) ? SORT_SQL[sortKey] : SORT_SQL.recent;

  const base = tx`
    with s as (${statsQuery(tx, bid)}),
    b as (
      select c.id, c.name, c.phone, c.whatsapp, c.instagram, c.email, c.created_at,
        (c.created_at at time zone ${tz})::date as created_date,
        coalesce(s.order_count, 0) as order_count,
        coalesce(s.total_spent_minor, 0)::bigint as total_spent_minor,
        coalesce(s.outstanding_minor, 0)::bigint as outstanding_minor,
        s.first_order_date, s.last_order_date
      from app.customers c left join s on s.customer_id = c.id
      where ${where}
    )`;
  const [{ count } = { count: 0 }] = await tx<{ count: number }[]>`${base} select count(*)::int as count from b where ${segmentWhere}`;
  const rows = await tx<(CustomerListRow & { createdDate: string })[]>`
    ${base}
    select b.*,
      coalesce((select json_agg(json_build_object('id', t.id, 'name', t.name) order by t.name)
                from app.customer_tag_assignments ta join app.customer_tags t on t.id = ta.tag_id
                where ta.customer_id = b.id), '[]'::json) as tags
    from b
    where ${segmentWhere}
    order by ${tx.unsafe(sort)}
    limit ${window.limit} offset ${window.offset}`;
  const money = canSeeMoney(ctx);
  return {
    total: count,
    rows: rows.map(({ createdDate: _createdDate, ...r }) =>
      money ? r : { ...r, totalSpentMinor: null, outstandingMinor: null },
    ),
  };
}

/** SQL for one segment; mirrors customerSegments() in lib/validation/customer.ts. */
function segmentCondition(tx: Tx, segment: Segment, rules: SegmentRules, today: string) {
  const cut = segmentCutoffs(today, rules);
  switch (segment) {
    case "new":
      return tx`b.first_order_date >= ${cut.newSince}::date`;
    case "repeat":
      return tx`b.order_count >= 2`;
    case "frequent":
      return tx`b.order_count >= ${rules.frequentOrders}`;
    case "high_value":
      return tx`(b.order_count > 0 and b.total_spent_minor >= ${rules.highValueMinor})`;
    case "inactive":
      return tx`coalesce(b.last_order_date, b.created_date) < ${cut.inactiveBefore}::date`;
    case "has_balance":
      return tx`b.outstanding_minor > 0`;
  }
}

export async function listCustomers(ctx: BusinessContext, f: CustomerFilters): Promise<Page<CustomerListRow>> {
  assertRead(ctx);
  const { page, limit, offset } = pageParams(f.page, 25);
  return tenantTx(ctx, async (tx) => {
    const { rows, total } = await queryCustomers(tx, ctx, f, { limit, offset });
    return toPage(rows, total, page, limit);
  });
}

/** Number of customers in each segment the user may see (for the filter chips). */
export async function segmentCounts(ctx: BusinessContext): Promise<{ all: number } & Partial<Record<Segment, number>>> {
  assertRead(ctx);
  const segments = availableSegments(ctx);
  return tenantTx(ctx, async (tx) => {
    const bid = ctx.business.id;
    const rules = await loadSegmentRules(tx, bid);
    const today = businessToday(ctx);
    const [row] = await tx<Record<string, number>[]>`
      with s as (${statsQuery(tx, bid)}),
      b as (
        select coalesce(s.order_count, 0) as order_count, coalesce(s.total_spent_minor, 0) as total_spent_minor,
          coalesce(s.outstanding_minor, 0) as outstanding_minor, s.first_order_date, s.last_order_date,
          (c.created_at at time zone ${ctx.business.timezone})::date as created_date
        from app.customers c left join s on s.customer_id = c.id
        where c.business_id = ${bid} and c.deleted_at is null
      )
      select ${segments.reduce(
        (acc, seg, i) => tx`${acc}, count(*) filter (where ${segmentCondition(tx, seg, rules, today)})::int as ${tx(`seg_${i}`)}`,
        tx`count(*)::int as total`,
      )}
      from b`;
    const out: { all: number } & Partial<Record<Segment, number>> = { all: row?.total ?? 0 };
    // Result columns are camel-cased: seg_0 → seg0.
    segments.forEach((seg, i) => (out[seg] = row?.[`seg${i}`] ?? 0));
    return out;
  });
}

export async function listTags(ctx: BusinessContext): Promise<{ id: string; name: string; count: number }[]> {
  assertRead(ctx);
  return tenantTx(ctx, (tx) =>
    tx<{ id: string; name: string; count: number }[]>`
      select t.id, t.name,
        (select count(*)::int from app.customer_tag_assignments a join app.customers c on c.id = a.customer_id
          where a.tag_id = t.id and c.deleted_at is null) as count
      from app.customer_tags t where t.business_id = ${ctx.business.id} order by t.name`,
  );
}

/** Rows for the CSV export of the current filtered list (needs data.export). */
export async function exportCustomers(ctx: BusinessContext, f: CustomerFilters): Promise<{ rows: (CustomerListRow & { area: string | null; notes: string | null })[]; money: boolean }> {
  assertRead(ctx);
  if (!can(ctx, "data.export")) throw new AppError("forbidden");
  assertFeature(ctx, "export");
  return tenantTx(ctx, async (tx) => {
    const { rows } = await queryCustomers(tx, ctx, f, { limit: 20_000, offset: 0 });
    const ids = rows.map((r) => r.id);
    const extra = ids.length
      ? await tx<{ id: string; notes: string | null; area: string | null }[]>`
          select c.id, c.notes,
            (select a.area from app.customer_addresses a where a.customer_id = c.id order by a.is_default desc, a.created_at desc limit 1) as area
          from app.customers c where c.business_id = ${ctx.business.id} and c.id = any(${ids}::uuid[])`
      : [];
    const byId = new Map(extra.map((e) => [e.id, e]));
    await audit(tx, ctx, "customer.exported", null, null, { count: rows.length });
    return {
      rows: rows.map((r) => ({ ...r, area: byId.get(r.id)?.area ?? null, notes: byId.get(r.id)?.notes ?? null })),
      money: canSeeMoney(ctx),
    };
  });
}

// ---------------------------------------------------------------------------
// Detail
// ---------------------------------------------------------------------------

export interface CustomerAddress extends KuwaitAddress {
  id: string;
  label: string | null;
  isDefault: boolean;
}

export interface CustomerDetail {
  id: string;
  name: string;
  phone: string | null;
  whatsapp: string | null;
  instagram: string | null;
  email: string | null;
  preferredLanguage: "ar" | "en";
  marketingConsent: boolean;
  marketingConsentAt: Date | null;
  notes: string | null;
  createdAt: Date;
  createdByName: string | null;
  stats: {
    orderCount: number;
    completedCount: number;
    totalSpentMinor: number | null;
    averageOrderMinor: number | null;
    outstandingMinor: number | null;
    firstOrderDate: string | null;
    lastOrderDate: string | null;
  };
  segments: Segment[];
  addresses: CustomerAddress[];
  tags: { id: string; name: string }[];
  notesLog: { id: string; body: string; createdAt: Date; authorName: string | null }[];
  canSeeMoney: boolean;
}

const ADDRESS_COLUMNS = (tx: Tx) => tx`
  a.id, a.label, a.is_default, a.governorate, a.area, a.block, a.street, a.avenue, a.building, a.floor,
  a.apartment, a.paci_number, a.landmark, a.maps_url, a.instructions`;

export async function getCustomer(ctx: BusinessContext, customerId: string): Promise<CustomerDetail | null> {
  assertRead(ctx);
  if (!isUuid(customerId)) return null;
  const money = canSeeMoney(ctx);
  return tenantTx(ctx, async (tx) => {
    const bid = ctx.business.id;
    const [c] = await tx<(Omit<CustomerDetail, "stats" | "segments" | "addresses" | "tags" | "notesLog" | "canSeeMoney"> & { createdDate: string })[]>`
      select c.id, c.name, c.phone, c.whatsapp, c.instagram, c.email, c.preferred_language, c.marketing_consent,
             c.marketing_consent_at, c.notes, c.created_at, (c.created_at at time zone ${ctx.business.timezone})::date as created_date,
             coalesce(p.full_name, p.email) as created_by_name
      from app.customers c left join app.profiles p on p.id = c.created_by
      where c.id = ${customerId} and c.business_id = ${bid} and c.deleted_at is null`;
    if (!c) return null;
    const [s] = await tx<
      { orderCount: number; completedCount: number; totalSpentMinor: number; outstandingMinor: number; firstOrderDate: string | null; lastOrderDate: string | null }[]
    >`${statsQuery(tx, bid, customerId)}`;
    const stats = {
      orderCount: s?.orderCount ?? 0,
      completedCount: s?.completedCount ?? 0,
      totalSpentMinor: s?.totalSpentMinor ?? 0,
      outstandingMinor: s?.outstandingMinor ?? 0,
      firstOrderDate: s?.firstOrderDate ?? null,
      lastOrderDate: s?.lastOrderDate ?? null,
    };
    const rules = await loadSegmentRules(tx, bid);
    const allowed = availableSegments(ctx);
    const segments = customerSegments({ ...stats, createdDate: c.createdDate }, rules, businessToday(ctx)).filter((x) => allowed.includes(x));
    const addresses = await tx<CustomerAddress[]>`
      select ${ADDRESS_COLUMNS(tx)} from app.customer_addresses a
      where a.customer_id = ${customerId} and a.business_id = ${bid} order by a.is_default desc, a.created_at`;
    const tags = await tx<{ id: string; name: string }[]>`
      select t.id, t.name from app.customer_tag_assignments ta join app.customer_tags t on t.id = ta.tag_id
      where ta.customer_id = ${customerId} and ta.business_id = ${bid} order by t.name`;
    const notesLog = await tx<CustomerDetail["notesLog"]>`
      select n.id, n.body, n.created_at, coalesce(p.full_name, p.email) as author_name
      from app.customer_notes n left join app.profiles p on p.id = n.author_id
      where n.customer_id = ${customerId} and n.business_id = ${bid} order by n.created_at desc limit 100`;
    const { createdDate: _createdDate, ...customer } = c;
    return {
      ...customer,
      stats: {
        orderCount: stats.orderCount,
        completedCount: stats.completedCount,
        firstOrderDate: stats.firstOrderDate,
        lastOrderDate: stats.lastOrderDate,
        totalSpentMinor: money ? stats.totalSpentMinor : null,
        // Integer minor units divided by a count: no float money conversion involved.
        averageOrderMinor: money && stats.completedCount > 0 ? Math.round(stats.totalSpentMinor / stats.completedCount) : null,
        outstandingMinor: money ? stats.outstandingMinor : null,
      },
      segments,
      addresses,
      tags,
      notesLog,
      canSeeMoney: money,
    };
  });
}

/** Small search for picking another customer (merge target). */
export async function searchCustomers(ctx: BusinessContext, query: string, excludeId?: string) {
  assertRead(ctx);
  const q = normalizeDigits(query).trim().slice(0, 100);
  if (q.length < 2) return [];
  const digits = q.replace(/\D/g, "");
  return tenantTx(ctx, (tx) =>
    tx<{ id: string; name: string; phone: string | null; instagram: string | null }[]>`
      select c.id, c.name, c.phone, c.instagram from app.customers c
      where c.business_id = ${ctx.business.id} and c.deleted_at is null
        ${excludeId && isUuid(excludeId) ? tx`and c.id <> ${excludeId}` : tx``}
        and (c.name ilike ${likePattern(q)} or c.instagram ilike ${likePattern(q.replace(/^@+/, "") || q)}
             ${digits.length >= 3 ? tx`or c.phone like ${likePattern(digits)}` : tx``})
      order by lower(c.name) limit 8`,
  );
}

// ---------------------------------------------------------------------------
// Create, edit, delete
// ---------------------------------------------------------------------------

async function assertPhoneFree(tx: Tx, ctx: BusinessContext, phone: string | null, exceptId?: string) {
  if (!phone) return;
  const [dup] = await tx<{ id: string; name: string }[]>`
    select id, name from app.customers
    where business_id = ${ctx.business.id} and phone = ${phone} and deleted_at is null
      ${exceptId ? tx`and id <> ${exceptId}` : tx``}
    limit 1`;
  if (dup) throw new AppError("duplicate_phone", "customer", { customerId: dup.id, customerName: dup.name });
}

function addressValues(a: KuwaitAddress) {
  return {
    governorate: a.governorate ?? null,
    area: a.area ?? null,
    block: a.block ?? null,
    street: a.street ?? null,
    avenue: a.avenue ?? null,
    building: a.building ?? null,
    floor: a.floor ?? null,
    apartment: a.apartment ?? null,
    paci_number: a.paciNumber ?? null,
    landmark: a.landmark ?? null,
    maps_url: a.mapsUrl ?? null,
    instructions: a.instructions ?? null,
  };
}

function parseCustomer(raw: unknown): CustomerInput {
  const parsed = customerInputSchema.safeParse(raw);
  if (!parsed.success) invalid(parsed.error, "customer");
  return parsed.data;
}

export async function createCustomer(ctx: BusinessContext, raw: unknown): Promise<{ id: string }> {
  assertWrite(ctx);
  const input = parseCustomer(raw);
  return tenantTx(ctx, async (tx) => {
    await assertPhoneFree(tx, ctx, input.phone);
    const [row] = await tx<{ id: string }[]>`
      insert into app.customers (business_id, name, phone, whatsapp, instagram, email, preferred_language,
                                 marketing_consent, marketing_consent_at, notes, created_by)
      values (${ctx.business.id}, ${input.name}, ${input.phone}, ${input.whatsapp}, ${input.instagram}, ${input.email},
              ${input.preferredLanguage}, ${input.marketingConsent}, ${input.marketingConsent ? new Date() : null},
              ${input.notes}, ${ctx.userId})
      returning id`;
    if (!row) throw new AppError("unknown");
    if (input.address && !isEmptyAddress(input.address)) {
      await tx`insert into app.customer_addresses ${tx({
        business_id: ctx.business.id,
        customer_id: row.id,
        is_default: true,
        ...addressValues(input.address),
      })}`;
    }
    await audit(tx, ctx, "customer.created", "customer", row.id, { name: input.name });
    return { id: row.id };
  });
}

export async function updateCustomer(ctx: BusinessContext, customerId: string, raw: unknown): Promise<void> {
  assertWrite(ctx);
  if (!isUuid(customerId)) throw new AppError("not_found");
  const input = parseCustomer(raw);
  await tenantTx(ctx, async (tx) => {
    const [current] = await tx<{ id: string }[]>`
      select id from app.customers where id = ${customerId} and business_id = ${ctx.business.id} and deleted_at is null for update`;
    if (!current) throw new AppError("not_found");
    await assertPhoneFree(tx, ctx, input.phone, customerId);
    await tx`
      update app.customers set
        name = ${input.name}, phone = ${input.phone}, whatsapp = ${input.whatsapp}, instagram = ${input.instagram},
        email = ${input.email}, preferred_language = ${input.preferredLanguage}, notes = ${input.notes},
        marketing_consent_at = case when ${input.marketingConsent}::boolean and not marketing_consent then now()
                                    when ${input.marketingConsent}::boolean then marketing_consent_at else null end,
        marketing_consent = ${input.marketingConsent}
      where id = ${customerId}`;
    if (input.address && !isEmptyAddress(input.address)) {
      const values = addressValues(input.address);
      const updated = await tx`
        update app.customer_addresses set ${tx(values)}
        where id = (select id from app.customer_addresses where customer_id = ${customerId} and business_id = ${ctx.business.id}
                    order by is_default desc, created_at limit 1)
        returning id`;
      if (updated.length === 0) {
        await tx`insert into app.customer_addresses ${tx({ business_id: ctx.business.id, customer_id: customerId, is_default: true, ...values })}`;
      }
    }
    await audit(tx, ctx, "customer.updated", "customer", customerId);
  });
}

/** Soft delete: orders keep their customer name snapshot; the phone becomes free for a new customer. */
export async function deleteCustomer(ctx: BusinessContext, customerId: string): Promise<void> {
  assertWrite(ctx);
  if (!isUuid(customerId)) throw new AppError("not_found");
  await tenantTx(ctx, async (tx) => {
    const rows = await tx`update app.customers set deleted_at = now()
      where id = ${customerId} and business_id = ${ctx.business.id} and deleted_at is null returning id`;
    if (rows.length === 0) throw new AppError("not_found");
    await audit(tx, ctx, "customer.deleted", "customer", customerId);
  });
}

// ---------------------------------------------------------------------------
// Addresses
// ---------------------------------------------------------------------------

async function lockCustomer(tx: Tx, ctx: BusinessContext, customerId: string) {
  if (!isUuid(customerId)) throw new AppError("not_found");
  const [c] = await tx<{ id: string }[]>`
    select id from app.customers where id = ${customerId} and business_id = ${ctx.business.id} and deleted_at is null for update`;
  if (!c) throw new AppError("not_found");
}

export async function saveAddress(ctx: BusinessContext, customerId: string, addressId: string | null, raw: unknown): Promise<{ id: string }> {
  assertWrite(ctx);
  const parsed = customerAddressSchema.safeParse(raw);
  if (!parsed.success) invalid(parsed.error, "address");
  const input = parsed.data;
  if (isEmptyAddress(input)) throw new AppError("validation", "address", { fieldErrors: { area: "addressEmpty" } });
  return tenantTx(ctx, async (tx) => {
    await lockCustomer(tx, ctx, customerId);
    const [{ count } = { count: 0 }] = await tx<{ count: number }[]>`
      select count(*)::int as count from app.customer_addresses where customer_id = ${customerId} and business_id = ${ctx.business.id}`;
    const makeDefault = input.isDefault || count === 0;
    if (makeDefault) {
      await tx`update app.customer_addresses set is_default = false where customer_id = ${customerId} and business_id = ${ctx.business.id} and is_default`;
    }
    const values = { label: input.label, ...addressValues(input) };
    let id: string;
    if (addressId) {
      if (!isUuid(addressId)) throw new AppError("not_found");
      const [row] = await tx<{ id: string }[]>`
        update app.customer_addresses set ${tx(values)}${makeDefault ? tx`, is_default = true` : tx``}
        where id = ${addressId} and customer_id = ${customerId} and business_id = ${ctx.business.id} returning id`;
      if (!row) throw new AppError("not_found");
      id = row.id;
    } else {
      const [row] = await tx<{ id: string }[]>`
        insert into app.customer_addresses ${tx({ business_id: ctx.business.id, customer_id: customerId, is_default: makeDefault, ...values })}
        returning id`;
      if (!row) throw new AppError("unknown");
      id = row.id;
    }
    await ensureDefaultAddress(tx, ctx, customerId);
    await audit(tx, ctx, addressId ? "customer.address_updated" : "customer.address_added", "customer", customerId, { addressId: id });
    return { id };
  });
}

/** Keeps exactly one default when the customer has addresses. */
async function ensureDefaultAddress(tx: Tx, ctx: BusinessContext, customerId: string) {
  await tx`
    update app.customer_addresses set is_default = true
    where id = (select id from app.customer_addresses where customer_id = ${customerId} and business_id = ${ctx.business.id}
                order by is_default desc, created_at desc limit 1)
      and not exists (select 1 from app.customer_addresses where customer_id = ${customerId} and business_id = ${ctx.business.id} and is_default)`;
}

export async function setDefaultAddress(ctx: BusinessContext, customerId: string, addressId: string): Promise<void> {
  assertWrite(ctx);
  if (!isUuid(addressId)) throw new AppError("not_found");
  await tenantTx(ctx, async (tx) => {
    await lockCustomer(tx, ctx, customerId);
    const [exists] = await tx`select 1 from app.customer_addresses where id = ${addressId} and customer_id = ${customerId} and business_id = ${ctx.business.id}`;
    if (!exists) throw new AppError("not_found");
    await tx`update app.customer_addresses set is_default = (id = ${addressId}) where customer_id = ${customerId} and business_id = ${ctx.business.id}`;
    await audit(tx, ctx, "customer.address_default", "customer", customerId, { addressId });
  });
}

export async function deleteAddress(ctx: BusinessContext, customerId: string, addressId: string): Promise<void> {
  assertWrite(ctx);
  if (!isUuid(addressId)) throw new AppError("not_found");
  await tenantTx(ctx, async (tx) => {
    await lockCustomer(tx, ctx, customerId);
    const rows = await tx`delete from app.customer_addresses where id = ${addressId} and customer_id = ${customerId} and business_id = ${ctx.business.id} returning id`;
    if (rows.length === 0) throw new AppError("not_found");
    await ensureDefaultAddress(tx, ctx, customerId);
    await audit(tx, ctx, "customer.address_deleted", "customer", customerId, { addressId });
  });
}

// ---------------------------------------------------------------------------
// Tags and notes
// ---------------------------------------------------------------------------

/** Assigns an existing tag (by id) or a tag by name, creating it when new. */
export async function assignTag(ctx: BusinessContext, customerId: string, tag: { id?: string | null; name?: string | null }): Promise<{ id: string; name: string }> {
  assertWrite(ctx);
  return tenantTx(ctx, async (tx) => {
    await lockCustomer(tx, ctx, customerId);
    let found: { id: string; name: string } | undefined;
    if (tag.id) {
      if (!isUuid(tag.id)) throw new AppError("not_found");
      [found] = await tx<{ id: string; name: string }[]>`select id, name from app.customer_tags where id = ${tag.id} and business_id = ${ctx.business.id}`;
      if (!found) throw new AppError("not_found");
    } else {
      const parsed = tagNameSchema.safeParse(tag.name ?? "");
      if (!parsed.success) throw new AppError("validation", "tag", { fieldErrors: { tag: parsed.error.issues[0]?.message ?? "requiredField" } });
      [found] = await tx<{ id: string; name: string }[]>`
        insert into app.customer_tags (business_id, name) values (${ctx.business.id}, ${parsed.data})
        on conflict (business_id, name) do update set name = excluded.name
        returning id, name`;
      if (!found) throw new AppError("unknown");
    }
    await tx`insert into app.customer_tag_assignments (business_id, customer_id, tag_id)
      values (${ctx.business.id}, ${customerId}, ${found.id}) on conflict do nothing`;
    await audit(tx, ctx, "customer.tag_added", "customer", customerId, { tag: found.name });
    return found;
  });
}

export async function removeTag(ctx: BusinessContext, customerId: string, tagId: string): Promise<void> {
  assertWrite(ctx);
  if (!isUuid(customerId) || !isUuid(tagId)) throw new AppError("not_found");
  await tenantTx(ctx, async (tx) => {
    await tx`delete from app.customer_tag_assignments where customer_id = ${customerId} and tag_id = ${tagId} and business_id = ${ctx.business.id}`;
    await audit(tx, ctx, "customer.tag_removed", "customer", customerId, { tagId });
  });
}

export async function addNote(ctx: BusinessContext, customerId: string, body: unknown): Promise<{ id: string }> {
  assertWrite(ctx);
  const parsed = noteSchema.safeParse({ body });
  if (!parsed.success) invalid(parsed.error, "note");
  return tenantTx(ctx, async (tx) => {
    await lockCustomer(tx, ctx, customerId);
    const [row] = await tx<{ id: string }[]>`
      insert into app.customer_notes (business_id, customer_id, body, author_id)
      values (${ctx.business.id}, ${customerId}, ${parsed.data.body}, ${ctx.userId}) returning id`;
    if (!row) throw new AppError("unknown");
    await audit(tx, ctx, "customer.note_added", "customer", customerId, { noteId: row.id });
    return row;
  });
}

/** Records that the merchant opened a WhatsApp chat with the customer (never that anything was delivered). */
export async function logWhatsAppOpened(ctx: BusinessContext, customerId: string): Promise<void> {
  assertRead(ctx);
  if (!isUuid(customerId)) return;
  await tenantTx(ctx, (tx) => tx`
    insert into app.communication_events (business_id, customer_id, channel, action, created_by)
    select ${ctx.business.id}, c.id, 'whatsapp', 'link_opened', ${ctx.userId}
    from app.customers c where c.id = ${customerId} and c.business_id = ${ctx.business.id}`);
}

// ---------------------------------------------------------------------------
// Merge duplicates
// ---------------------------------------------------------------------------

/**
 * Moves everything from `sourceId` to `targetId` in one transaction, then soft-deletes the source with
 * merged_into_id set. Empty contact fields on the target are filled from the source.
 */
export async function mergeCustomers(ctx: BusinessContext, sourceId: string, targetId: string): Promise<{ orders: number; payments: number }> {
  assertWrite(ctx);
  if (!isUuid(sourceId) || !isUuid(targetId)) throw new AppError("not_found");
  if (sourceId === targetId) throw new AppError("validation", "same customer");
  const bid = ctx.business.id;
  return tenantTx(ctx, async (tx) => {
    const both = await tx<{ id: string; name: string; phone: string | null; whatsapp: string | null; instagram: string | null; email: string | null; notes: string | null; marketingConsent: boolean }[]>`
      select id, name, phone, whatsapp, instagram, email, notes, marketing_consent from app.customers
      where business_id = ${bid} and id in (${sourceId}, ${targetId}) and deleted_at is null
      order by id for update`;
    const source = both.find((c) => c.id === sourceId);
    const target = both.find((c) => c.id === targetId);
    if (!source || !target) throw new AppError("not_found");

    const [{ hasDefault } = { hasDefault: false }] = await tx<{ hasDefault: boolean }[]>`
      select exists (select 1 from app.customer_addresses where customer_id = ${targetId} and is_default) as has_default`;
    await tx`update app.customer_addresses set customer_id = ${targetId}, is_default = ${hasDefault ? tx`false` : tx`is_default`}
      where business_id = ${bid} and customer_id = ${sourceId}`;
    await tx`update app.customer_notes set customer_id = ${targetId} where business_id = ${bid} and customer_id = ${sourceId}`;
    await tx`insert into app.customer_tag_assignments (business_id, customer_id, tag_id)
      select business_id, ${targetId}, tag_id from app.customer_tag_assignments where business_id = ${bid} and customer_id = ${sourceId}
      on conflict do nothing`;
    await tx`delete from app.customer_tag_assignments where business_id = ${bid} and customer_id = ${sourceId}`;

    // Orders, payments, quotations and message logs are written by other modules under their own permissions.
    // Re-pointing their customer link is part of the merge this user is allowed to do (customers.write), so it
    // runs elevated, limited to this business and the two customers validated above. Amounts never change;
    // voided/failed payments are immutable and keep pointing at the merged (soft-deleted) record.
    const moved = await elevated(tx, async () => {
      const orders = await tx`update app.orders set customer_id = ${targetId} where business_id = ${bid} and customer_id = ${sourceId} returning id`;
      const payments = await tx`update app.payments set customer_id = ${targetId}
        where business_id = ${bid} and customer_id = ${sourceId} and status not in ('voided', 'failed') returning id`;
      await tx`update app.quotations set customer_id = ${targetId} where business_id = ${bid} and customer_id = ${sourceId}`;
      await tx`update app.communication_events set customer_id = ${targetId} where business_id = ${bid} and customer_id = ${sourceId}`;
      return { orders: orders.length, payments: payments.length };
    });

    await tx`update app.customers set merged_into_id = ${targetId} where business_id = ${bid} and merged_into_id = ${sourceId}`;
    // Delete the source first so its phone is free for the target (the unique index ignores deleted rows).
    await tx`update app.customers set merged_into_id = ${targetId}, deleted_at = now() where id = ${sourceId}`;
    const notes =
      source.notes && target.notes && source.notes !== target.notes ? `${target.notes}\n${source.notes}` : (target.notes ?? source.notes);
    await tx`
      update app.customers set
        phone = coalesce(phone, ${source.phone}), whatsapp = coalesce(whatsapp, ${source.whatsapp}),
        instagram = coalesce(instagram, ${source.instagram}), email = coalesce(email, ${source.email}), notes = ${notes}
      where id = ${targetId}`;
    await audit(tx, ctx, "customer.merged", "customer", targetId, { sourceId, sourceName: source.name, ...moved });
    return moved;
  });
}

// ---------------------------------------------------------------------------
// CSV import
// ---------------------------------------------------------------------------

export type ImportAction = "create" | "existing" | "duplicate" | "error";

export interface ImportPreviewRow {
  line: number;
  name: string;
  phone: string | null;
  instagram: string | null;
  email: string | null;
  area: string | null;
  action: ImportAction;
  errors: Partial<Record<ImportField, string>>;
  duplicateOf: number | null;
  existingName: string | null;
}

export interface ImportPreview {
  headerError: "empty" | "missingName" | "tooManyRows" | null;
  columns: ImportField[];
  rows: ImportPreviewRow[];
  counts: { create: number; existing: number; duplicate: number; error: number };
}

async function analyseImport(tx: Tx, ctx: BusinessContext, text: string) {
  const parsed = parseCustomerCsv(text);
  const phones = [...new Set(parsed.rows.map((r) => r.phone).filter((p): p is string => !!p))];
  const existing = phones.length
    ? await tx<{ id: string; name: string; phone: string }[]>`
        select id, name, phone from app.customers
        where business_id = ${ctx.business.id} and deleted_at is null and phone = any(${phones}::text[])`
    : [];
  const byPhone = new Map(existing.map((e) => [e.phone, e]));
  const rows = parsed.rows.map((r) => {
    const match = r.phone ? byPhone.get(r.phone) : undefined;
    const action: ImportAction = Object.keys(r.errors).length > 0 ? "error" : r.duplicateOf !== null ? "duplicate" : match ? "existing" : "create";
    return { ...r, action, existingId: match?.id ?? null, existingName: match?.name ?? null };
  });
  return { parsed, rows };
}

export async function previewImport(ctx: BusinessContext, text: string): Promise<ImportPreview> {
  assertWrite(ctx);
  assertFeature(ctx, "csv_import");
  if (typeof text !== "string" || text.length > 5_000_000) throw new AppError("validation", "file");
  return tenantTx(ctx, async (tx) => {
    const { parsed, rows } = await analyseImport(tx, ctx, text);
    const counts = { create: 0, existing: 0, duplicate: 0, error: 0 };
    for (const r of rows) counts[r.action]++;
    return {
      headerError: parsed.headerError,
      columns: (Object.keys(parsed.columns) as ImportField[]).sort(),
      counts,
      rows: rows.map((r) => ({
        line: r.line,
        name: r.name,
        phone: r.phone,
        instagram: r.instagram,
        email: r.email,
        area: r.area,
        action: r.action,
        errors: r.errors,
        duplicateOf: r.duplicateOf,
        existingName: r.existingName,
      })),
    };
  });
}

/** Imports in one transaction. Existing customers (same phone) are skipped or updated; rows with errors are skipped. */
export async function runImport(ctx: BusinessContext, text: string, mode: "skip" | "update"): Promise<{ created: number; updated: number; skipped: number }> {
  assertWrite(ctx);
  assertFeature(ctx, "csv_import");
  if (typeof text !== "string" || text.length > 5_000_000) throw new AppError("validation", "file");
  if (mode !== "skip" && mode !== "update") throw new AppError("validation", "mode");
  const bid = ctx.business.id;
  return tenantTx(ctx, async (tx) => {
    const { parsed, rows } = await analyseImport(tx, ctx, text);
    if (parsed.headerError) throw new AppError("validation", parsed.headerError, { reason: parsed.headerError });

    const toCreate = rows.filter((r) => r.action === "create").map((r) => ({ ...r, id: randomUUID() }));
    if (toCreate.length > 0) {
      await tx`insert into app.customers ${tx(
        toCreate.map((r) => ({
          id: r.id,
          business_id: bid,
          name: r.name,
          phone: r.phone,
          whatsapp: r.phone,
          instagram: r.instagram,
          email: r.email,
          notes: r.notes,
          created_by: ctx.userId,
        })),
      )}`;
      const withArea = toCreate.filter((r) => r.area);
      if (withArea.length > 0) {
        await tx`insert into app.customer_addresses ${tx(
          withArea.map((r) => ({ business_id: bid, customer_id: r.id, is_default: true, area: r.area, governorate: r.governorate })),
        )}`;
      }
    }

    const toUpdate = mode === "update" ? rows.filter((r) => r.action === "existing" && r.existingId) : [];
    if (toUpdate.length > 0) {
      const col = <K extends keyof (typeof toUpdate)[number]>(k: K) => toUpdate.map((r) => r[k] ?? null);
      await tx`
        update app.customers c set
          name = v.name,
          instagram = coalesce(v.instagram, c.instagram),
          email = coalesce(v.email, c.email),
          notes = coalesce(v.notes, c.notes)
        from unnest(${col("existingId") as string[]}::uuid[], ${col("name") as string[]}::text[], ${col("instagram") as string[]}::text[],
                    ${col("email") as string[]}::text[], ${col("notes") as string[]}::text[]) as v(id, name, instagram, email, notes)
        where c.id = v.id and c.business_id = ${bid} and c.deleted_at is null`;
      const withArea = toUpdate.filter((r) => r.area);
      if (withArea.length > 0) {
        // Only for customers who have no address yet; existing addresses are never overwritten by an import.
        await tx`
          insert into app.customer_addresses (business_id, customer_id, is_default, area, governorate)
          select ${bid}, v.id, true, v.area, v.governorate
          from unnest(${withArea.map((r) => r.existingId!)}::uuid[], ${withArea.map((r) => r.area!)}::text[],
                      ${withArea.map((r) => r.governorate) as string[]}::text[]) as v(id, area, governorate)
          where not exists (select 1 from app.customer_addresses a where a.customer_id = v.id)`;
      }
    }
    const result = { created: toCreate.length, updated: toUpdate.length, skipped: rows.length - toCreate.length - toUpdate.length };
    await audit(tx, ctx, "customer.imported", null, null, { ...result, mode });
    return result;
  });
}
