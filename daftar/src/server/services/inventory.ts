import "server-only";
import { isUuid } from "@/server/db";
import { AppError } from "@/server/errors";
import { assertFeature, can, tenantTx, type BusinessContext } from "@/server/context";
import { isIsoDate } from "@/lib/finance/period";
import { fieldErrors } from "@/lib/validation/common";
import { adjustStockSchema, inventorySettingsSchema, MOVEMENT_REASONS } from "@/lib/validation/product";
import { audit, likePattern, pageParams, toPage, type Page } from "./common";
import { canSeeCosts } from "./orders";

/**
 * Stock levels and movements. Stock only changes through two database functions:
 * - app.order_stock(order, action): deduct / restore / return, called by the orders service;
 * - app.adjust_stock(product, variant, delta, reason, note): manual purchases, counts and damage (here).
 * Never update stock_quantity directly.
 */

export interface InventorySettings {
  enabled: boolean;
  deductOn: "confirmed" | "completed";
}

export async function getInventorySettings(ctx: BusinessContext): Promise<InventorySettings> {
  const [row] = await tenantTx(
    ctx,
    (tx) =>
      tx<{ inventoryEnabled: boolean; stockDeductOn: "confirmed" | "completed" }[]>`
      select inventory_enabled, stock_deduct_on from app.business_settings where business_id = ${ctx.business.id}`,
  );
  return { enabled: row?.inventoryEnabled ?? false, deductOn: row?.stockDeductOn ?? "confirmed" };
}

/** Turns stock tracking on or off and sets when orders take stock. Applies to status changes from now on. */
export async function updateInventorySettings(ctx: BusinessContext, raw: unknown): Promise<InventorySettings> {
  if (!can(ctx, "business.manage")) throw new AppError("forbidden", "business.manage");
  const parsed = inventorySettingsSchema.safeParse(raw);
  if (!parsed.success) throw new AppError("validation", "inventory_settings", { fieldErrors: fieldErrors(parsed.error) });
  const input = parsed.data;
  if (input.enabled) assertFeature(ctx, "inventory");
  return tenantTx(ctx, async (tx) => {
    const rows = await tx`update app.business_settings set inventory_enabled = ${input.enabled}, stock_deduct_on = ${input.deductOn}
      where business_id = ${ctx.business.id} returning business_id`;
    if (rows.length === 0) throw new AppError("not_found");
    await audit(tx, ctx, "inventory.settings_changed", "business", ctx.business.id, input);
    return input;
  });
}

// ---------------------------------------------------------------------------
// Stock levels
// ---------------------------------------------------------------------------

export interface StockRow {
  productId: string;
  variantId: string | null;
  nameAr: string;
  nameEn: string | null;
  variantName: string | null;
  sku: string | null;
  stock: number;
  threshold: number | null;
  unitCostMinor: number | null;
  /** stock × unit cost (positive stock with a known cost only). */
  valueMinor: number | null;
  isLow: boolean;
  isOut: boolean;
  isActive: boolean;
}

export interface StockSummary {
  items: number;
  low: number;
  out: number;
  /** Stock value at cost; null when costs are hidden from this user. */
  valueMinor: number | null;
  /** Some items in stock have no recorded cost, so the value is incomplete. */
  valueIncomplete: boolean;
}

export interface StockFilters {
  q?: string;
  level?: string; // low | out
  page?: string | number;
  pageSize?: number;
}

export async function listStockLevels(ctx: BusinessContext, f: StockFilters): Promise<{ page: Page<StockRow>; summary: StockSummary }> {
  if (!can(ctx, "inventory.read")) throw new AppError("forbidden");
  const showCosts = canSeeCosts(ctx);
  const { page, limit, offset } = pageParams(f.page, f.pageSize ?? 30);
  return tenantTx(ctx, async (tx) => {
    // One row per stock-holding unit: options of tracked products, or the product itself when it has none
    // (or still holds stock of its own).
    const flagged = tx`
      with items as (
        select p.id as product_id, null::uuid as variant_id, p.name_ar, p.name_en, null::text as variant_name, p.sku,
               p.stock_quantity as stock, p.low_stock_threshold as threshold, p.cost_minor as unit_cost, p.is_active
        from app.products p
        where p.business_id = ${ctx.business.id} and p.deleted_at is null and p.track_inventory
          and (p.stock_quantity <> 0 or not exists (select 1 from app.product_variants v where v.product_id = p.id and v.is_active))
        union all
        select p.id, v.id, p.name_ar, p.name_en, v.name, coalesce(v.sku, p.sku), v.stock_quantity, p.low_stock_threshold,
               coalesce(v.cost_minor, p.cost_minor), p.is_active
        from app.product_variants v join app.products p on p.id = v.product_id
        where p.business_id = ${ctx.business.id} and p.deleted_at is null and p.track_inventory and v.is_active
      ),
      flagged as (
        select i.*, i.stock <= 0 as is_out, (i.threshold is not null and i.stock > 0 and i.stock <= i.threshold) as is_low
        from items i
      )`;
    const [s] = await tx<{ items: number; low: number; out: number; value: number; incomplete: boolean }[]>`
      ${flagged}
      select count(*)::int as items,
             count(*) filter (where is_low)::int as low,
             count(*) filter (where is_out)::int as out,
             coalesce(sum(stock::bigint * unit_cost) filter (where stock > 0 and unit_cost is not null), 0)::bigint as value,
             coalesce(bool_or(stock > 0 and unit_cost is null), false) as incomplete
      from flagged`;
    const q = f.q?.trim();
    const conditions = [
      tx`true`,
      ...(q
        ? [
            tx`(name_ar ilike ${likePattern(q)} or name_en ilike ${likePattern(q)} or variant_name ilike ${likePattern(q)} or sku ilike ${likePattern(q)})`,
          ]
        : []),
      ...(f.level === "low" ? [tx`(is_low or is_out)`] : f.level === "out" ? [tx`is_out`] : []),
    ];
    const where = conditions.reduce((acc, c, i) => (i === 0 ? tx`${c}` : tx`${acc} and ${c}`));
    const rows = await tx<(StockRow & { unitCost: number | null; total: number })[]>`
      ${flagged}
      select product_id, variant_id, name_ar, name_en, variant_name, sku, stock, threshold, unit_cost, is_low, is_out, is_active,
             count(*) over ()::int as total
      from flagged
      where ${where}
      order by is_out desc, is_low desc, name_ar, variant_name nulls first
      limit ${limit} offset ${offset}`;
    const total = rows[0]?.total ?? 0;
    const out: StockRow[] = rows.map(({ total: _t, unitCost, ...r }) => ({
      ...r,
      unitCostMinor: showCosts ? unitCost : null,
      valueMinor: showCosts && unitCost !== null && r.stock > 0 ? r.stock * unitCost : null,
    }));
    return {
      page: toPage(out, total, page, limit),
      summary: {
        items: s?.items ?? 0,
        low: s?.low ?? 0,
        out: s?.out ?? 0,
        valueMinor: showCosts ? (s?.value ?? 0) : null,
        valueIncomplete: showCosts ? Boolean(s?.incomplete) : false,
      },
    };
  });
}

export interface StockProductOption {
  id: string;
  nameAr: string;
  nameEn: string | null;
  stock: number;
  variants: { id: string; name: string; stock: number }[];
}

/** Tracked products and their active options, for the adjust dialog and the movements filter. */
export async function listTrackedProducts(ctx: BusinessContext): Promise<StockProductOption[]> {
  if (!can(ctx, "inventory.read")) return [];
  return tenantTx(
    ctx,
    (tx) =>
      tx<StockProductOption[]>`
      select p.id, p.name_ar, p.name_en, p.stock_quantity as stock,
             coalesce((select json_agg(json_build_object('id', v.id, 'name', v.name, 'stock', v.stock_quantity) order by v.sort, v.created_at)
                       from app.product_variants v where v.product_id = p.id and v.is_active), '[]'::json) as variants
      from app.products p
      where p.business_id = ${ctx.business.id} and p.deleted_at is null and p.track_inventory
      order by p.is_active desc, p.name_ar
      limit 1000`,
  );
}

// ---------------------------------------------------------------------------
// Adjustments
// ---------------------------------------------------------------------------

/** Manual stock change (purchase, count adjustment, damage) through app.adjust_stock. Returns the new stock. */
export async function adjustStock(ctx: BusinessContext, raw: unknown): Promise<{ stock: number }> {
  if (!can(ctx, "inventory.write")) throw new AppError("forbidden", "inventory.write");
  assertFeature(ctx, "inventory");
  const parsed = adjustStockSchema.safeParse(raw);
  if (!parsed.success) throw new AppError("validation", "adjust_stock", { fieldErrors: fieldErrors(parsed.error) });
  const input = parsed.data;
  return tenantTx(ctx, async (tx) => {
    const [p] = await tx<{ trackInventory: boolean; stockQuantity: number; nameAr: string }[]>`
      select track_inventory, stock_quantity, name_ar from app.products
      where id = ${input.productId} and business_id = ${ctx.business.id} and deleted_at is null for update`;
    if (!p) throw new AppError("not_found", "product");
    if (!p.trackInventory) throw new AppError("invalid_state", "not_tracked");
    let current = p.stockQuantity;
    if (input.variantId) {
      const [v] = await tx<{ stockQuantity: number }[]>`
        select stock_quantity from app.product_variants
        where id = ${input.variantId} and product_id = ${input.productId} and business_id = ${ctx.business.id} for update`;
      if (!v) throw new AppError("not_found", "variant");
      current = v.stockQuantity;
    }
    if (input.delta < 0 && current + input.delta < 0) {
      throw new AppError("validation", "below_zero", { fieldErrors: { quantity: "exceedsStock" } });
    }
    const [row] = await tx<{ stock: number }[]>`
      select app.adjust_stock(${input.productId}, ${input.variantId}, ${input.delta}, ${input.reason}, ${input.note}) as stock`;
    await audit(tx, ctx, "inventory.adjusted", "product", input.productId, {
      variantId: input.variantId,
      delta: input.delta,
      reason: input.reason,
    });
    return { stock: row?.stock ?? current + input.delta };
  });
}

// ---------------------------------------------------------------------------
// Movements
// ---------------------------------------------------------------------------

export interface MovementFilters {
  productId?: string;
  reason?: string;
  from?: string;
  to?: string;
  page?: string | number;
  pageSize?: number;
}

export interface MovementRow {
  id: string;
  productId: string;
  nameAr: string | null;
  nameEn: string | null;
  variantName: string | null;
  quantityDelta: number;
  reason: string;
  note: string | null;
  orderId: string | null;
  /** Null when the order is not visible to this user. */
  orderNumber: string | null;
  createdAt: Date;
  byName: string | null;
}

export async function listMovements(ctx: BusinessContext, f: MovementFilters): Promise<Page<MovementRow>> {
  if (!can(ctx, "inventory.read")) throw new AppError("forbidden");
  const { page, limit, offset } = pageParams(f.page, f.pageSize ?? 30);
  const tz = ctx.business.timezone;
  return tenantTx(ctx, async (tx) => {
    const conditions = [
      tx`m.business_id = ${ctx.business.id}`,
      ...(f.productId && isUuid(f.productId) ? [tx`m.product_id = ${f.productId}`] : []),
      ...(f.reason && (MOVEMENT_REASONS as readonly string[]).includes(f.reason) ? [tx`m.reason = ${f.reason}`] : []),
      ...(f.from && isIsoDate(f.from) ? [tx`m.created_at >= ((${f.from}::date)::timestamp at time zone ${tz})`] : []),
      ...(f.to && isIsoDate(f.to) ? [tx`m.created_at < (((${f.to}::date) + 1)::timestamp at time zone ${tz})`] : []),
    ];
    const where = conditions.reduce((acc, c, i) => (i === 0 ? tx`${c}` : tx`${acc} and ${c}`));
    const rows = await tx<(MovementRow & { total: number })[]>`
      select m.id, m.product_id, p.name_ar, p.name_en, v.name as variant_name, m.quantity_delta, m.reason, m.note,
             m.order_id, o.order_number, m.created_at, pr.full_name as by_name,
             count(*) over ()::int as total
      from app.inventory_movements m
      left join app.products p on p.id = m.product_id
      left join app.product_variants v on v.id = m.variant_id
      left join app.orders o on o.id = m.order_id
      left join app.profiles pr on pr.id = m.created_by
      where ${where}
      order by m.created_at desc, m.id
      limit ${limit} offset ${offset}`;
    const total = rows[0]?.total ?? 0;
    return toPage(
      rows.map(({ total: _t, ...r }) => r),
      total,
      page,
      limit,
    );
  });
}
