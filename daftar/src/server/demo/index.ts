import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import { withSystem, withUser, type Tx } from "@/server/db";
import { todayInZone } from "@/lib/finance/period";
import { buildDemoPlan, DEMO_BUSINESS, DEMO_PRODUCTS, type DemoOrder } from "@/lib/demo/plan";
import { GOVERNORATES } from "@/lib/kuwait/areas";

const TZ = "Asia/Kuwait";
const SLOTS = ["10:00-12:00", "12:00-15:00", "15:00-18:00", "18:00-21:00"];
const ZONE_FEES: Record<string, number> = { capital: 1500, hawalli: 1500, farwaniya: 2000, mubarak_al_kabeer: 2000, ahmadi: 2500, jahra: 2500 };

/** Kuwait has no daylight saving time: local time = UTC+3 all year. */
function at(date: string, hour: number, minute = 0): Date {
  return new Date(`${date}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00+03:00`);
}

function minDate(a: Date, b: Date): Date {
  return a < b ? a : b;
}

/** The user's demo business, if they opened one before. */
export async function findDemoBusiness(userId: string): Promise<string | null> {
  return withUser(userId, async (tx) => {
    const [row] = await tx<{ id: string }[]>`
      select id from app.businesses where owner_id = ${userId} and is_demo and deleted_at is null order by created_at limit 1`;
    return row?.id ?? null;
  });
}

/**
 * Creates the fictional "Rose Desserts" business for this user, filled with 90 days of generated records.
 * It is a separate business flagged is_demo: demo records never mix with the user's real data.
 */
export async function createDemoBusiness(userId: string, locale: "ar" | "en" = "ar"): Promise<string> {
  const today = todayInZone(TZ);
  const plan = buildDemoPlan(today);
  const now = new Date();
  return withUser(userId, async (tx) => {
    const slug = `rose-desserts-demo-${randomBytes(3).toString("hex")}`;
    const [{ id: businessId } = { id: "" }] = await tx<{ id: string }[]>`
      select app.create_business(${locale === "en" ? DEMO_BUSINESS.nameEn : DEMO_BUSINESS.nameAr}, ${slug}, ${DEMO_BUSINESS.category},
        'KW', 'KWD', ${TZ}, ${locale}, ${["instagram", "whatsapp", "tiktok"]}, true) as id`;
    if (!businessId) throw new Error("demo business was not created");

    await tx`update app.businesses set onboarding_completed_at = now(), order_prefix = 'RD', address = 'الكويت' where id = ${businessId}`;
    await tx`update app.business_settings set inventory_enabled = true, stock_deduct_on = 'confirmed', delivery_slots = ${SLOTS},
      max_orders_per_day = 12, invoice_terms = ${"هذه فاتورة تجريبية لنشاط وهمي."} where business_id = ${businessId}`;
    await tx`insert into app.delivery_zones ${tx(GOVERNORATES.map((g) => ({ business_id: businessId, governorate: g, area: null, fee_minor: ZONE_FEES[g] ?? 2000 })))}`;

    // Products --------------------------------------------------------------------------------------
    const productIds = new Map<string, string>();
    const productRows = DEMO_PRODUCTS.map((p) => {
      const id = randomUUID();
      productIds.set(p.key, id);
      return {
        id,
        business_id: businessId,
        name_ar: p.nameAr,
        name_en: p.nameEn,
        type: p.type,
        price_minor: p.priceMinor,
        cost_minor: p.costMinor,
        packaging_cost_minor: p.packagingMinor,
        track_inventory: p.trackInventory,
        stock_quantity: 0,
        low_stock_threshold: p.lowStockThreshold,
      };
    });
    await tx`insert into app.products ${tx(productRows)}`;

    // Customers -------------------------------------------------------------------------------------
    const firstOrder = new Map<number, string>();
    for (const o of plan.orders) if (!firstOrder.has(o.customerRef) || o.orderDate < firstOrder.get(o.customerRef)!) firstOrder.set(o.customerRef, o.orderDate);
    const customerIds = plan.customers.map(() => randomUUID());
    await tx`insert into app.customers ${tx(
      plan.customers.map((c, i) => ({
        id: customerIds[i]!,
        business_id: businessId,
        name: c.name,
        phone: c.phone,
        preferred_language: c.preferredLanguage,
        instagram: c.instagram,
        created_by: userId,
        created_at: at(firstOrder.get(c.ref) ?? today, 9),
      })),
    )}`;
    await tx`insert into app.customer_addresses ${tx(
      plan.customers.map((c, i) => ({
        business_id: businessId,
        customer_id: customerIds[i]!,
        label: c.preferredLanguage === "en" ? "Home" : "البيت",
        governorate: c.address.governorate,
        area: c.address.area,
        block: c.address.block,
        street: c.address.street,
        avenue: c.address.avenue,
        building: c.address.building,
        is_default: true,
      })),
    )}`;

    // Orders ----------------------------------------------------------------------------------------
    const years = [...new Set(plan.orders.map((o) => Number(o.orderDate.slice(0, 4))))].sort();
    const numbers = new Map<DemoOrder, string>();
    for (const year of years) {
      const inYear = plan.orders.filter((o) => Number(o.orderDate.slice(0, 4)) === year);
      const seqs = await tx<{ n: number }[]>`select app.next_counter(${businessId}, 'order', ${year}) as n from generate_series(1, ${inYear.length})`;
      const sorted = seqs.map((s) => Number(s.n)).sort((a, b) => a - b);
      inYear.forEach((o, i) => numbers.set(o, `RD-${year}-${String(sorted[i]).padStart(4, "0")}`));
    }
    const orderIds = plan.orders.map(() => randomUUID());
    const orderRows = plan.orders.map((o, i) => {
      const c = plan.customers[o.customerRef]!;
      const created = at(o.orderDate, 9 + (i % 12), (i * 7) % 60);
      const slotHour = Number(o.deliverySlot.slice(0, 2));
      const finished = minDate(at(o.deliveryDate, slotHour + 1), new Date(now.getTime() - 30 * 60_000));
      const a = o.amounts;
      return {
        id: orderIds[i]!,
        business_id: businessId,
        order_number: numbers.get(o)!,
        customer_id: customerIds[o.customerRef]!,
        customer_name: c.name,
        customer_phone: c.phone,
        status: o.status,
        channel: o.channel,
        priority: o.priority,
        order_date: o.orderDate,
        delivery_date: o.deliveryDate,
        delivery_slot: o.deliverySlot,
        fulfillment: o.fulfillment,
        delivery_address:
          o.fulfillment === "delivery"
            ? tx.json({
                governorate: c.address.governorate,
                area: c.address.area,
                block: c.address.block,
                street: c.address.street,
                avenue: c.address.avenue,
                building: c.address.building,
                floor: null,
                apartment: null,
                paciNumber: null,
                landmark: null,
                mapsUrl: null,
                instructions: null,
              })
            : null,
        recipient_name: o.recipientName,
        gift_message: o.giftMessage,
        subtotal_minor: a.subtotalMinor,
        discount_minor: a.discountMinor,
        delivery_fee_minor: a.deliveryFeeMinor,
        tax_minor: a.taxMinor,
        total_minor: a.totalMinor,
        customization_cost_minor: o.customizationCostMinor,
        packaging_cost_minor: o.packagingCostMinor,
        courier_cost_minor: o.courierCostMinor,
        processing_fee_minor: o.processingFeeMinor,
        cogs_minor: a.cogsMinor,
        cogs_complete: a.cogsComplete,
        direct_costs_minor: a.directCostsMinor,
        paid_minor: o.summary.paidMinor,
        refunded_minor: o.summary.refundedMinor,
        allowance_minor: o.summary.allowanceMinor,
        outstanding_minor: o.summary.outstandingMinor,
        payment_status: o.summary.paymentStatus,
        net_sales_minor: o.profit.netSalesMinor,
        gross_profit_minor: o.profit.grossProfitMinor,
        contribution_minor: o.profit.contributionMinor,
        confirmed_at: o.status === "pending" ? null : created,
        completed_at: o.status === "completed" || o.status === "returned" ? finished : null,
        delivered_at: (o.status === "completed" || o.status === "returned") && o.fulfillment === "delivery" ? finished : null,
        cancelled_at: o.status === "cancelled" ? minDate(at(o.orderDate, 21), now) : null,
        cancel_reason: o.cancelReason,
        created_by: userId,
        created_at: created,
      };
    });
    for (let i = 0; i < orderRows.length; i += 100) await tx`insert into app.orders ${tx(orderRows.slice(i, i + 100))}`;

    const itemRows = plan.orders.flatMap((o, i) =>
      o.items.map((it, sort) => ({
        business_id: businessId,
        order_id: orderIds[i]!,
        product_id: productIds.get(it.productKey)!,
        name: it.name,
        options: it.options,
        quantity: it.quantity,
        unit_price_minor: it.unitPriceMinor,
        unit_cost_minor: it.unitCostMinor,
        line_subtotal_minor: it.quantity * it.unitPriceMinor,
        sort,
      })),
    );
    for (let i = 0; i < itemRows.length; i += 200) await tx`insert into app.order_items ${tx(itemRows.slice(i, i + 200))}`;

    const paymentRows = plan.orders.flatMap((o, i) =>
      o.payments.map((p, k) => ({
        business_id: businessId,
        order_id: orderIds[i]!,
        customer_id: customerIds[o.customerRef]!,
        kind: p.kind,
        amount_minor: p.amountMinor,
        method: p.method,
        refund_reason: p.refundReason,
        is_deposit: p.isDeposit,
        paid_at: minDate(at(p.paidOn, p.hour, (i + k * 13) % 60), now),
        recorded_by: userId,
      })),
    );
    for (let i = 0; i < paymentRows.length; i += 200) await tx`insert into app.payments ${tx(paymentRows.slice(i, i + 200))}`;

    // Inventory: opening stock and purchases, then the same stock functions orders use. ------------------
    for (const m of plan.stock) {
      await tx`select app.adjust_stock(${productIds.get(m.productKey)!}, null, ${m.delta}, ${m.reason}, ${m.note})`;
    }
    const deductIds = plan.orders.flatMap((o, i) => (o.status !== "pending" && !(o.status === "cancelled" && o.payments.length === 0) ? [orderIds[i]!] : []));
    await tx`select app.order_stock(id, 'deduct') from unnest(${deductIds}::uuid[]) as id`;
    const cancelledIds = plan.orders.flatMap((o, i) => (o.status === "cancelled" && o.payments.length > 0 ? [orderIds[i]!] : []));
    if (cancelledIds.length) await tx`select app.order_stock(id, 'restore') from unnest(${cancelledIds}::uuid[]) as id`;
    const returnedIds = plan.orders.flatMap((o, i) => (o.status === "returned" ? [orderIds[i]!] : []));
    if (returnedIds.length) await tx`select app.order_stock(id, 'return') from unnest(${returnedIds}::uuid[]) as id`;

    // Expenses --------------------------------------------------------------------------------------
    const categories = await tx<{ id: string; key: string }[]>`select id, key from app.expense_categories where business_id = ${businessId}`;
    const categoryId = new Map(categories.map((c) => [c.key, c.id]));
    await tx`insert into app.expenses ${tx(
      plan.expenses.map((e) => ({
        business_id: businessId,
        category_id: categoryId.get(e.categoryKey)!,
        amount_minor: e.amountMinor,
        spent_on: e.spentOn,
        description: e.description,
        supplier: e.supplier,
        payment_method: e.method,
        created_by: userId,
      })),
    )}`;

    await tx`insert into app.audit_logs (business_id, actor_id, action, entity_type, entity_id, data)
      values (${businessId}, ${userId}, 'demo.generated', 'business', ${businessId}, ${tx.json({ orders: plan.orders.length, customers: plan.customers.length })})`;
    return businessId;
  });
}

/**
 * Deletes the user's demo business and everything in it, then builds a fresh one.
 * Only businesses flagged is_demo and owned by this user can be removed here.
 */
export async function resetDemoBusiness(userId: string, locale: "ar" | "en" = "ar"): Promise<string> {
  await deleteDemoBusinesses(userId);
  return createDemoBusiness(userId, locale);
}

export async function deleteDemoBusinesses(userId: string): Promise<void> {
  await withSystem(async (tx: Tx) => {
    await tx`select set_config('app.allow_purge', 'on', true)`;
    await tx`update app.profiles set last_business_id = null
      where id = ${userId} and last_business_id in (select id from app.businesses where owner_id = ${userId} and is_demo)`;
    await tx`delete from app.businesses where owner_id = ${userId} and is_demo`;
  });
}
