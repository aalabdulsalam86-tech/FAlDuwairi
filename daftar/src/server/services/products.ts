import "server-only";
import type { Tx } from "@/server/db";
import { isUuid, pgCode } from "@/server/db";
import { AppError } from "@/server/errors";
import { can, tenantTx, type BusinessContext } from "@/server/context";
import { rateLimit } from "@/server/rate-limit";
import { belongsToBusiness, copyObject, newObjectPath, removeObjects, signedUrl, signedUrls, uploadObject } from "@/server/storage";
import { hasFeature } from "@/lib/entitlements";
import { fieldErrors } from "@/lib/validation/common";
import {
  categoryNameSchema,
  detectImageType,
  IMAGE_MAX_BYTES,
  imageProblem,
  productInputSchema,
  variantInputSchema,
  type ProductInput,
  type ProductType,
  type VariantInput,
} from "@/lib/validation/product";
import { audit, likePattern, pageParams, toPage, type Page } from "./common";
import { canSeeCosts, canSeeMoney, elevated } from "./orders";

/**
 * Product catalogue: products, options (variants), categories and product images.
 * Stock numbers are only ever changed through app.adjust_stock / app.order_stock (see inventory.ts).
 */

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function parseProduct(ctx: BusinessContext, raw: unknown): ProductInput {
  const parsed = productInputSchema(ctx.business.currency).safeParse(raw);
  if (!parsed.success) throw new AppError("validation", "product", { fieldErrors: fieldErrors(parsed.error) });
  return parsed.data;
}

function parseVariant(ctx: BusinessContext, raw: unknown): VariantInput {
  const parsed = variantInputSchema(ctx.business.currency).safeParse(raw);
  if (!parsed.success) throw new AppError("validation", "variant", { fieldErrors: fieldErrors(parsed.error) });
  return parsed.data;
}

function requireWrite(ctx: BusinessContext) {
  if (!can(ctx, "products.write")) throw new AppError("forbidden", "products.write");
}

function inventoryAllowed(ctx: BusinessContext): boolean {
  return hasFeature(ctx.entitlements, "inventory");
}

/** Maps a duplicate-SKU violation that slipped past the pre-check (concurrent save) to a field error. */
function mapSkuConflict(error: unknown): never {
  if (pgCode(error) === "23505" && String((error as { constraint_name?: string }).constraint_name ?? "").startsWith("products_sku")) {
    throw new AppError("validation", "sku", { fieldErrors: { sku: "skuTaken" } });
  }
  throw error;
}

async function assertSkuFree(tx: Tx, ctx: BusinessContext, sku: string | null, exceptId: string | null) {
  if (!sku) return;
  const [dup] = await tx<{ id: string }[]>`
    select id from app.products
    where business_id = ${ctx.business.id} and sku = ${sku} and deleted_at is null
      ${exceptId ? tx`and id <> ${exceptId}` : tx``}
    limit 1`;
  if (dup) throw new AppError("validation", "sku", { fieldErrors: { sku: "skuTaken" } });
}

async function assertCategory(tx: Tx, ctx: BusinessContext, categoryId: string | null) {
  if (!categoryId) return;
  const [c] = await tx<{ id: string }[]>`
    select id from app.product_categories where id = ${categoryId} and business_id = ${ctx.business.id}`;
  if (!c) throw new AppError("validation", "category", { fieldErrors: { categoryId: "validation" } });
}

export interface ProductLimitStatus {
  limit: number | null;
  used: number;
  reached: boolean;
}

/** Plan limit on active, non-deleted products. Demo businesses are unrestricted. */
export async function productLimitStatus(ctx: BusinessContext): Promise<ProductLimitStatus> {
  const limit = ctx.business.isDemo ? null : ctx.entitlements.limits.products;
  const used = await tenantTx(ctx, (tx) => countActive(tx, ctx));
  return { limit, used, reached: limit !== null && used >= limit };
}

async function countActive(tx: Tx, ctx: BusinessContext): Promise<number> {
  const [row] = await tx<{ count: number }[]>`
    select count(*)::int as count from app.products
    where business_id = ${ctx.business.id} and deleted_at is null and is_active`;
  return row?.count ?? 0;
}

/**
 * Throws plan_limit when one more active product would exceed the plan. The advisory lock serialises
 * concurrent creates for the same business so two requests cannot both take the last slot.
 */
async function assertProductLimit(tx: Tx, ctx: BusinessContext) {
  if (ctx.business.isDemo) return;
  const limit = ctx.entitlements.limits.products;
  if (limit === null) return;
  await tx`select pg_advisory_xact_lock(hashtextextended(${`products:${ctx.business.id}`}, 0))`;
  const used = await countActive(tx, ctx);
  if (used >= limit) throw new AppError("plan_limit", "products", { metric: "products", limit });
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

export const PRODUCT_SORTS = ["name", "newest", "price_desc", "price_asc"] as const;
const SORT_SQL: Record<(typeof PRODUCT_SORTS)[number], string> = {
  name: "x.is_active desc, x.name_ar asc",
  newest: "x.created_at desc",
  price_desc: "x.price_minor desc, x.name_ar asc",
  price_asc: "x.price_minor asc, x.name_ar asc",
};

export interface ProductFilters {
  q?: string;
  category?: string;
  status?: string; // active (default) | archived | all
  stock?: string; // low | out
  sort?: string;
  page?: string | number;
  pageSize?: number;
}

export interface ProductListRow {
  id: string;
  nameAr: string;
  nameEn: string | null;
  type: ProductType;
  sku: string | null;
  priceMinor: number;
  /** Price range when options have their own prices. */
  minPriceMinor: number;
  maxPriceMinor: number;
  costMinor: number | null;
  packagingCostMinor: number | null;
  isActive: boolean;
  trackInventory: boolean;
  stockTotal: number;
  lowStockThreshold: number | null;
  isLow: boolean;
  isOut: boolean;
  variantCount: number;
  categoryId: string | null;
  categoryName: string | null;
  imagePath: string | null;
  imageUrl: string | null;
  createdAt: Date;
}

export async function listProducts(ctx: BusinessContext, f: ProductFilters): Promise<Page<ProductListRow>> {
  if (!can(ctx, "products.read")) throw new AppError("forbidden");
  const { page, limit, offset } = pageParams(f.page, f.pageSize ?? 24);
  const sortKey = (PRODUCT_SORTS as readonly string[]).includes(f.sort ?? "") ? (f.sort as (typeof PRODUCT_SORTS)[number]) : "name";
  const showCosts = canSeeCosts(ctx);
  const rows = await tenantTx(ctx, async (tx) => {
    const q = f.q?.trim();
    const conditions = [
      tx`x.business_id = ${ctx.business.id}`,
      tx`x.deleted_at is null`,
      ...(f.status === "archived" ? [tx`not x.is_active`] : f.status === "all" ? [] : [tx`x.is_active`]),
      ...(q
        ? [
            tx`(x.name_ar ilike ${likePattern(q)} or x.name_en ilike ${likePattern(q)} or x.sku ilike ${likePattern(q)}
               or exists (select 1 from app.product_variants v where v.product_id = x.id and (v.name ilike ${likePattern(q)} or v.sku ilike ${likePattern(q)})))`,
          ]
        : []),
      ...(f.category === "none"
        ? [tx`x.category_id is null`]
        : f.category && isUuid(f.category)
          ? [tx`x.category_id = ${f.category}`]
          : []),
      ...(f.stock === "low" ? [tx`(x.is_low or x.is_out)`] : f.stock === "out" ? [tx`x.is_out`] : []),
    ];
    const where = conditions.reduce((acc, c, i) => (i === 0 ? tx`${c}` : tx`${acc} and ${c}`));
    return tx<(ProductListRow & { total: number })[]>`
      select x.*, count(*) over ()::int as total
      from (
        select p.id, p.business_id, p.deleted_at, p.name_ar, p.name_en, p.type, p.sku, p.price_minor, p.cost_minor,
               p.packaging_cost_minor, p.is_active, p.track_inventory, p.low_stock_threshold, p.image_path, p.created_at,
               p.category_id, c.name as category_name,
               coalesce(vs.variant_count, 0) as variant_count,
               coalesce(vs.min_price, p.price_minor) as min_price_minor,
               coalesce(vs.max_price, p.price_minor) as max_price_minor,
               case when vs.variant_count > 0 then vs.variant_stock + p.stock_quantity else p.stock_quantity end as stock_total,
               p.track_inventory and (case when vs.variant_count > 0 then vs.variant_stock + p.stock_quantity else p.stock_quantity end) <= 0 as is_out,
               p.track_inventory and p.low_stock_threshold is not null
                 and (case when vs.variant_count > 0 then vs.min_stock else p.stock_quantity end) <= p.low_stock_threshold as is_low
        from app.products p
        left join app.product_categories c on c.id = p.category_id
        left join lateral (
          select count(*)::int as variant_count, coalesce(sum(v.stock_quantity), 0)::int as variant_stock,
                 min(v.stock_quantity) as min_stock,
                 min(coalesce(v.price_minor, p.price_minor)) as min_price, max(coalesce(v.price_minor, p.price_minor)) as max_price
          from app.product_variants v where v.product_id = p.id and v.is_active
        ) vs on true
        where p.business_id = ${ctx.business.id}
      ) x
      where ${where}
      order by ${tx.unsafe(SORT_SQL[sortKey])}
      limit ${limit} offset ${offset}`;
  });
  const total = rows[0]?.total ?? 0;
  const urls = await signedUrls(rows.map((r) => (belongsToBusiness(r.imagePath, ctx.business.id) ? r.imagePath : null)));
  const out = rows.map(({ total: _total, ...r }) => ({
    ...r,
    imageUrl: r.imagePath ? (urls.get(r.imagePath) ?? null) : null,
    costMinor: showCosts ? r.costMinor : null,
    packagingCostMinor: showCosts ? r.packagingCostMinor : null,
  }));
  return toPage(out, total, page, limit);
}

export interface CategoryRow {
  id: string;
  name: string;
  productCount: number;
}

export async function listCategories(ctx: BusinessContext): Promise<CategoryRow[]> {
  if (!can(ctx, "products.read")) return [];
  return tenantTx(
    ctx,
    (tx) =>
      tx<CategoryRow[]>`
      select c.id, c.name,
             (select count(*)::int from app.products p where p.category_id = c.id and p.deleted_at is null) as product_count
      from app.product_categories c
      where c.business_id = ${ctx.business.id}
      order by c.sort, c.name`,
  );
}

export interface VariantRow {
  id: string;
  name: string;
  sku: string | null;
  priceMinor: number | null;
  costMinor: number | null;
  stockQuantity: number;
  isActive: boolean;
  sort: number;
}

export interface ProductPerformance {
  days: number;
  orders: number;
  units: number;
  /** Item sales before order-level discounts; null when the user may not see money. */
  revenueMinor: number | null;
  /** Revenue − known item costs; null when the user may not see costs. */
  grossProfitMinor: number | null;
  /** Some sold lines had no recorded cost, so profit is an estimate. */
  estimated: boolean;
}

export interface ProductMovementRow {
  id: string;
  variantName: string | null;
  quantityDelta: number;
  reason: string;
  note: string | null;
  orderId: string | null;
  orderNumber: string | null;
  createdAt: Date;
  byName: string | null;
}

export interface ProductDetail {
  id: string;
  nameAr: string;
  nameEn: string | null;
  description: string | null;
  categoryId: string | null;
  categoryName: string | null;
  type: ProductType;
  sku: string | null;
  priceMinor: number;
  costMinor: number | null;
  packagingCostMinor: number | null;
  prepMinutes: number | null;
  isActive: boolean;
  trackInventory: boolean;
  stockQuantity: number;
  lowStockThreshold: number | null;
  imagePath: string | null;
  imageUrl: string | null;
  createdAt: Date;
  updatedAt: Date;
  variants: VariantRow[];
  performance: ProductPerformance | null;
  movements: ProductMovementRow[];
  canSeeCosts: boolean;
}

const PERFORMANCE_DAYS = 90;

export async function getProduct(ctx: BusinessContext, productId: string): Promise<ProductDetail | null> {
  if (!can(ctx, "products.read") || !isUuid(productId)) return null;
  const showCosts = canSeeCosts(ctx);
  const showMoney = canSeeMoney(ctx);
  const detail = await tenantTx(ctx, async (tx) => {
    const [p] = await tx<Omit<ProductDetail, "variants" | "performance" | "movements" | "canSeeCosts" | "imageUrl">[]>`
      select p.id, p.name_ar, p.name_en, p.description, p.category_id, c.name as category_name, p.type, p.sku, p.price_minor,
             p.cost_minor, p.packaging_cost_minor, p.prep_minutes, p.is_active, p.track_inventory, p.stock_quantity,
             p.low_stock_threshold, p.image_path, p.created_at, p.updated_at
      from app.products p left join app.product_categories c on c.id = p.category_id
      where p.id = ${productId} and p.business_id = ${ctx.business.id} and p.deleted_at is null`;
    if (!p) return null;
    const variants = await tx<VariantRow[]>`
      select id, name, sku, price_minor, cost_minor, stock_quantity, is_active, sort
      from app.product_variants where product_id = ${productId} and business_id = ${ctx.business.id}
      order by sort, created_at`;

    let performance: ProductPerformance | null = null;
    if (can(ctx, "orders.read")) {
      const [perf] = await tx<{ orders: number; units: number; revenue: number; knownCost: number; missing: number }[]>`
        select count(distinct o.id)::int as orders,
               coalesce(sum(i.quantity), 0)::int as units,
               coalesce(sum(i.line_subtotal_minor), 0)::bigint as revenue,
               coalesce(sum(i.quantity::bigint * i.unit_cost_minor) filter (where i.unit_cost_minor is not null), 0)::bigint as known_cost,
               count(*) filter (where i.unit_cost_minor is null)::int as missing
        from app.order_items i
        join app.orders o on o.id = i.order_id
        where i.business_id = ${ctx.business.id} and i.product_id = ${productId}
          and o.status = 'completed' and o.deleted_at is null
          and o.completed_at >= now() - make_interval(days => ${PERFORMANCE_DAYS})`;
      const revenue = perf?.revenue ?? 0;
      performance = {
        days: PERFORMANCE_DAYS,
        orders: perf?.orders ?? 0,
        units: perf?.units ?? 0,
        revenueMinor: showMoney ? revenue : null,
        grossProfitMinor: showMoney && showCosts ? revenue - (perf?.knownCost ?? 0) : null,
        estimated: (perf?.missing ?? 0) > 0,
      };
    }

    const movements =
      can(ctx, "inventory.read") && p.trackInventory
        ? await tx<ProductMovementRow[]>`
            select m.id, v.name as variant_name, m.quantity_delta, m.reason, m.note, m.order_id, o.order_number, m.created_at,
                   pr.full_name as by_name
            from app.inventory_movements m
            left join app.product_variants v on v.id = m.variant_id
            left join app.orders o on o.id = m.order_id
            left join app.profiles pr on pr.id = m.created_by
            where m.business_id = ${ctx.business.id} and m.product_id = ${productId}
            order by m.created_at desc
            limit 8`
        : [];
    return { ...p, variants, performance, movements };
  });
  if (!detail) return null;
  const imageUrl = belongsToBusiness(detail.imagePath, ctx.business.id) ? await signedUrl(detail.imagePath) : null;
  return {
    ...detail,
    imageUrl,
    costMinor: showCosts ? detail.costMinor : null,
    packagingCostMinor: showCosts ? detail.packagingCostMinor : null,
    variants: showCosts ? detail.variants : detail.variants.map((v) => ({ ...v, costMinor: null })),
    canSeeCosts: showCosts,
  };
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

export async function createProduct(ctx: BusinessContext, raw: unknown): Promise<{ id: string }> {
  requireWrite(ctx);
  const input = parseProduct(ctx, raw);
  const showCosts = canSeeCosts(ctx);
  const opening = input.trackInventory ? (input.openingStock ?? 0) : 0;
  if (input.trackInventory && !inventoryAllowed(ctx)) throw new AppError("plan_feature", "inventory", { feature: "inventory" });
  if (opening > 0 && !can(ctx, "inventory.write")) throw new AppError("forbidden", "inventory.write");
  try {
    return await tenantTx(ctx, async (tx) => {
      if (input.isActive) await assertProductLimit(tx, ctx);
      await assertCategory(tx, ctx, input.categoryId);
      await assertSkuFree(tx, ctx, input.sku, null);
      const [row] = await tx<{ id: string }[]>`
        insert into app.products ${tx({
          business_id: ctx.business.id,
          category_id: input.categoryId,
          name_ar: input.nameAr,
          name_en: input.nameEn,
          description: input.description,
          sku: input.sku,
          type: input.type,
          price_minor: input.price ?? 0,
          cost_minor: showCosts ? input.cost : null,
          packaging_cost_minor: showCosts ? input.packagingCost : null,
          prep_minutes: input.prepMinutes,
          track_inventory: input.trackInventory,
          low_stock_threshold: input.trackInventory ? input.lowStockThreshold : null,
          is_active: input.isActive,
        })}
        returning id`;
      if (!row) throw new AppError("unknown");
      if (opening > 0) await tx`select app.adjust_stock(${row.id}, ${null}, ${opening}, 'initial', ${null})`;
      await audit(tx, ctx, "product.created", "product", row.id, { name: input.nameAr, priceMinor: input.price });
      return { id: row.id };
    });
  } catch (error) {
    mapSkuConflict(error);
  }
}

export async function updateProduct(ctx: BusinessContext, productId: string, raw: unknown): Promise<void> {
  requireWrite(ctx);
  if (!isUuid(productId)) throw new AppError("not_found");
  const input = parseProduct(ctx, raw);
  const showCosts = canSeeCosts(ctx);
  try {
    await tenantTx(ctx, async (tx) => {
      const [cur] = await tx<
        { isActive: boolean; trackInventory: boolean; stockQuantity: number; costMinor: number | null; packagingCostMinor: number | null }[]
      >`
        select is_active, track_inventory, stock_quantity, cost_minor, packaging_cost_minor from app.products
        where id = ${productId} and business_id = ${ctx.business.id} and deleted_at is null for update`;
      if (!cur) throw new AppError("not_found");
      if (input.trackInventory && !cur.trackInventory && !inventoryAllowed(ctx)) {
        throw new AppError("plan_feature", "inventory", { feature: "inventory" });
      }
      if (input.isActive && !cur.isActive) await assertProductLimit(tx, ctx);
      await assertCategory(tx, ctx, input.categoryId);
      await assertSkuFree(tx, ctx, input.sku, productId);
      // Staff who cannot see costs cannot change them either: keep what is stored.
      const cost = showCosts ? input.cost : cur.costMinor;
      const packaging = showCosts ? input.packagingCost : cur.packagingCostMinor;
      await tx`update app.products set
          category_id = ${input.categoryId}, name_ar = ${input.nameAr}, name_en = ${input.nameEn},
          description = ${input.description}, sku = ${input.sku}, type = ${input.type}, price_minor = ${input.price ?? 0},
          cost_minor = ${cost}, packaging_cost_minor = ${packaging}, prep_minutes = ${input.prepMinutes},
          track_inventory = ${input.trackInventory},
          low_stock_threshold = ${input.trackInventory ? input.lowStockThreshold : null},
          is_active = ${input.isActive}
        where id = ${productId}`;
      // Opening stock when tracking is switched on for a product that has none yet.
      const opening = input.openingStock ?? 0;
      if (input.trackInventory && !cur.trackInventory && cur.stockQuantity === 0 && opening > 0) {
        if (!can(ctx, "inventory.write")) throw new AppError("forbidden", "inventory.write");
        await tx`select app.adjust_stock(${productId}, ${null}, ${opening}, 'initial', ${null})`;
      }
      await audit(tx, ctx, "product.updated", "product", productId, { priceMinor: input.price });
    });
  } catch (error) {
    mapSkuConflict(error);
  }
}

/** Sets only the selling price (from the price calculator). */
export async function setProductPrice(ctx: BusinessContext, productId: string, rawPrice: unknown): Promise<void> {
  requireWrite(ctx);
  if (!isUuid(productId)) throw new AppError("not_found");
  const parsed = productInputSchema(ctx.business.currency).shape.price.safeParse(rawPrice);
  if (!parsed.success || parsed.data === null) {
    throw new AppError("validation", "price", {
      fieldErrors: { price: parsed.success ? "requiredField" : (parsed.error.issues[0]?.message ?? "invalidAmount") },
    });
  }
  const price = parsed.data;
  await tenantTx(ctx, async (tx) => {
    const rows = await tx`update app.products set price_minor = ${price}
      where id = ${productId} and business_id = ${ctx.business.id} and deleted_at is null returning id`;
    if (rows.length === 0) throw new AppError("not_found");
    await audit(tx, ctx, "product.price_changed", "product", productId, { priceMinor: price });
  });
}

/** Archive (hide from new orders) or bring back a product. */
export async function setProductActive(ctx: BusinessContext, productId: string, active: boolean): Promise<void> {
  requireWrite(ctx);
  if (!isUuid(productId)) throw new AppError("not_found");
  await tenantTx(ctx, async (tx) => {
    const [cur] = await tx<{ isActive: boolean }[]>`
      select is_active from app.products where id = ${productId} and business_id = ${ctx.business.id} and deleted_at is null for update`;
    if (!cur) throw new AppError("not_found");
    if (cur.isActive === active) return;
    if (active) await assertProductLimit(tx, ctx);
    await tx`update app.products set is_active = ${active} where id = ${productId}`;
    await audit(tx, ctx, active ? "product.restored" : "product.archived", "product", productId);
  });
}

/** Soft delete. Orders keep their own item snapshots (name, price, cost), so history is unchanged. */
export async function deleteProduct(ctx: BusinessContext, productId: string): Promise<void> {
  requireWrite(ctx);
  if (!isUuid(productId)) throw new AppError("not_found");
  await tenantTx(ctx, async (tx) => {
    const rows = await tx`update app.products set deleted_at = now(), is_active = false
      where id = ${productId} and business_id = ${ctx.business.id} and deleted_at is null returning id`;
    if (rows.length === 0) throw new AppError("not_found");
    await audit(tx, ctx, "product.deleted", "product", productId);
  });
}

/** Copies a product and its options (stock starts at zero; SKUs are left empty because they must be unique). */
export async function duplicateProduct(
  ctx: BusinessContext,
  productId: string,
  suffix: { ar: string; en: string },
): Promise<{ id: string }> {
  requireWrite(ctx);
  if (!isUuid(productId)) throw new AppError("not_found");
  const [source] = await tenantTx(
    ctx,
    (tx) =>
      tx<{ imagePath: string | null }[]>`
      select image_path from app.products where id = ${productId} and business_id = ${ctx.business.id} and deleted_at is null`,
  );
  if (!source) throw new AppError("not_found");
  let imagePath: string | null = null;
  if (belongsToBusiness(source.imagePath, ctx.business.id)) {
    const ext = source.imagePath.split(".").pop() ?? "jpg";
    const target = newObjectPath(ctx.business.id, "products", ext);
    if (await copyObject(source.imagePath, target)) imagePath = target;
  }
  try {
    return await tenantTx(ctx, async (tx) => {
      await assertProductLimit(tx, ctx);
      const [row] = await tx<{ id: string }[]>`
        insert into app.products (business_id, category_id, name_ar, name_en, description, image_path, type, price_minor,
                                  cost_minor, packaging_cost_minor, prep_minutes, track_inventory, low_stock_threshold, is_active)
        select business_id, category_id, left(name_ar || ${suffix.ar}, 120),
               case when name_en is null then null else left(name_en || ${suffix.en}, 120) end,
               description, ${imagePath}, type, price_minor, cost_minor, packaging_cost_minor, prep_minutes, track_inventory,
               low_stock_threshold, true
        from app.products where id = ${productId} and business_id = ${ctx.business.id} and deleted_at is null
        returning id`;
      if (!row) throw new AppError("not_found");
      await tx`
        insert into app.product_variants (business_id, product_id, name, options, price_minor, cost_minor, is_active, sort)
        select business_id, ${row.id}, name, options, price_minor, cost_minor, is_active, sort
        from app.product_variants where product_id = ${productId} and business_id = ${ctx.business.id}`;
      await audit(tx, ctx, "product.duplicated", "product", row.id, { from: productId });
      return { id: row.id };
    });
  } catch (error) {
    await removeObjects([imagePath]);
    throw error;
  }
}

export async function createCategory(ctx: BusinessContext, rawName: unknown): Promise<{ id: string; name: string }> {
  requireWrite(ctx);
  const parsed = categoryNameSchema.safeParse(rawName);
  if (!parsed.success)
    throw new AppError("validation", "category", { fieldErrors: { name: parsed.error.issues[0]?.message ?? "validation" } });
  const name = parsed.data;
  return tenantTx(ctx, async (tx) => {
    const [existing] = await tx<{ id: string; name: string }[]>`
      select id, name from app.product_categories where business_id = ${ctx.business.id} and lower(name) = lower(${name})`;
    if (existing) return existing;
    const [row] = await tx<{ id: string; name: string }[]>`
      insert into app.product_categories (business_id, name, sort)
      values (${ctx.business.id}, ${name},
              (select coalesce(max(sort), 0) + 1 from app.product_categories where business_id = ${ctx.business.id}))
      on conflict (business_id, name) do update set name = excluded.name
      returning id, name`;
    if (!row) throw new AppError("unknown");
    await audit(tx, ctx, "product_category.created", "product_category", row.id, { name });
    return row;
  });
}

// ---------------------------------------------------------------------------
// Options (variants)
// ---------------------------------------------------------------------------

async function lockProduct(tx: Tx, ctx: BusinessContext, productId: string) {
  const [p] = await tx<{ id: string; trackInventory: boolean }[]>`
    select id, track_inventory from app.products
    where id = ${productId} and business_id = ${ctx.business.id} and deleted_at is null for update`;
  if (!p) throw new AppError("not_found", "product");
  return p;
}

export async function saveVariant(
  ctx: BusinessContext,
  productId: string,
  variantId: string | null,
  raw: unknown,
): Promise<{ id: string }> {
  requireWrite(ctx);
  if (!isUuid(productId) || (variantId !== null && !isUuid(variantId))) throw new AppError("not_found");
  const input = parseVariant(ctx, raw);
  const showCosts = canSeeCosts(ctx);
  return tenantTx(ctx, async (tx) => {
    const product = await lockProduct(tx, ctx, productId);
    if (variantId) {
      const [cur] = await tx<{ costMinor: number | null }[]>`
        select cost_minor from app.product_variants where id = ${variantId} and product_id = ${productId} and business_id = ${ctx.business.id}`;
      if (!cur) throw new AppError("not_found", "variant");
      await tx`update app.product_variants set
          name = ${input.name}, price_minor = ${input.price}, cost_minor = ${showCosts ? input.cost : cur.costMinor},
          sku = ${input.sku}, is_active = ${input.isActive}
        where id = ${variantId}`;
      await audit(tx, ctx, "product_variant.updated", "product", productId, { variantId });
      return { id: variantId };
    }
    const opening = product.trackInventory ? (input.openingStock ?? 0) : 0;
    if (opening > 0 && !can(ctx, "inventory.write")) throw new AppError("forbidden", "inventory.write");
    const [row] = await tx<{ id: string }[]>`
      insert into app.product_variants (business_id, product_id, name, sku, price_minor, cost_minor, is_active, sort)
      values (${ctx.business.id}, ${productId}, ${input.name}, ${input.sku}, ${input.price}, ${showCosts ? input.cost : null},
              ${input.isActive},
              (select coalesce(max(sort), -1) + 1 from app.product_variants where product_id = ${productId}))
      returning id`;
    if (!row) throw new AppError("unknown");
    if (opening > 0) await tx`select app.adjust_stock(${productId}, ${row.id}, ${opening}, 'initial', ${null})`;
    await audit(tx, ctx, "product_variant.created", "product", productId, { variantId: row.id, name: input.name });
    return { id: row.id };
  });
}

/**
 * Deletes an option that was never sold and holds no stock. Otherwise it must be switched off instead,
 * so order history and stock records stay intact.
 */
export async function deleteVariant(ctx: BusinessContext, productId: string, variantId: string): Promise<void> {
  requireWrite(ctx);
  if (!isUuid(productId) || !isUuid(variantId)) throw new AppError("not_found");
  await tenantTx(ctx, async (tx) => {
    const product = await lockProduct(tx, ctx, productId);
    const [v] = await tx<{ stockQuantity: number }[]>`
      select stock_quantity from app.product_variants where id = ${variantId} and product_id = ${productId} and business_id = ${ctx.business.id}`;
    if (!v) throw new AppError("not_found", "variant");
    // Look at every order of this business (not only those this user may open) before deleting.
    const [use] = await elevated(
      tx,
      () =>
        tx<{ used: boolean }[]>`
        select exists (select 1 from app.order_items where business_id = ${ctx.business.id} and variant_id = ${variantId}) as used`,
    );
    if (use?.used || (product.trackInventory && v.stockQuantity !== 0)) throw new AppError("invalid_state", "variant_in_use");
    await tx`delete from app.product_variants where id = ${variantId}`;
    await audit(tx, ctx, "product_variant.deleted", "product", productId, { variantId });
  });
}

export async function moveVariant(ctx: BusinessContext, productId: string, variantId: string, direction: "up" | "down"): Promise<void> {
  requireWrite(ctx);
  if (!isUuid(productId) || !isUuid(variantId)) throw new AppError("not_found");
  await tenantTx(ctx, async (tx) => {
    await lockProduct(tx, ctx, productId);
    const list = await tx<{ id: string }[]>`
      select id from app.product_variants where product_id = ${productId} and business_id = ${ctx.business.id} order by sort, created_at`;
    const ids = list.map((r) => r.id);
    const i = ids.indexOf(variantId);
    if (i < 0) throw new AppError("not_found", "variant");
    const j = direction === "up" ? i - 1 : i + 1;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    for (const [sort, id] of ids.entries()) {
      await tx`update app.product_variants set sort = ${sort} where id = ${id}`;
    }
  });
}

// ---------------------------------------------------------------------------
// Images
// ---------------------------------------------------------------------------

/**
 * Stores a product photo in the private bucket at `${businessId}/products/<uuid>.<ext>`.
 * The type is decided by the file's magic bytes, never by its name or the browser's claim.
 */
export async function uploadProductImage(ctx: BusinessContext, productId: string, file: unknown): Promise<{ imageUrl: string | null }> {
  requireWrite(ctx);
  if (!isUuid(productId)) throw new AppError("not_found");
  if (!(file instanceof Blob)) throw new AppError("validation", "image", { fieldErrors: { image: "imageEmpty" } });
  if (file.size > IMAGE_MAX_BYTES) throw new AppError("validation", "image", { fieldErrors: { image: "imageTooLarge" } });
  await rateLimit(`product-image:${ctx.userId}`, 40, 600);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const problem = imageProblem(bytes);
  if (problem) throw new AppError("validation", "image", { fieldErrors: { image: problem } });
  const type = detectImageType(bytes)!;

  const [exists] = await tenantTx(
    ctx,
    (tx) =>
      tx<{ id: string }[]>`select id from app.products where id = ${productId} and business_id = ${ctx.business.id} and deleted_at is null`,
  );
  if (!exists) throw new AppError("not_found");

  const path = newObjectPath(ctx.business.id, "products", type.ext);
  try {
    await uploadObject(path, bytes, type.mime);
  } catch (error) {
    console.error("[daftar] product image upload failed", error);
    throw new AppError("unknown", "upload");
  }
  let previous: string | null = null;
  try {
    await tenantTx(ctx, async (tx) => {
      const [cur] = await tx<{ imagePath: string | null }[]>`
        select image_path from app.products where id = ${productId} and business_id = ${ctx.business.id} and deleted_at is null for update`;
      if (!cur) throw new AppError("not_found");
      previous = cur.imagePath;
      await tx`update app.products set image_path = ${path} where id = ${productId}`;
      await audit(tx, ctx, "product.image_changed", "product", productId);
    });
  } catch (error) {
    await removeObjects([path]);
    throw error;
  }
  if (belongsToBusiness(previous, ctx.business.id)) await removeObjects([previous]);
  return { imageUrl: await signedUrl(path) };
}

export async function removeProductImage(ctx: BusinessContext, productId: string): Promise<void> {
  requireWrite(ctx);
  if (!isUuid(productId)) throw new AppError("not_found");
  let previous: string | null = null;
  await tenantTx(ctx, async (tx) => {
    const [cur] = await tx<{ imagePath: string | null }[]>`
      select image_path from app.products where id = ${productId} and business_id = ${ctx.business.id} and deleted_at is null for update`;
    if (!cur) throw new AppError("not_found");
    previous = cur.imagePath;
    await tx`update app.products set image_path = null where id = ${productId}`;
    await audit(tx, ctx, "product.image_removed", "product", productId);
  });
  if (belongsToBusiness(previous, ctx.business.id)) await removeObjects([previous]);
}
