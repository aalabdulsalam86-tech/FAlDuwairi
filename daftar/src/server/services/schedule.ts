import "server-only";
import type { Tx } from "@/server/db";
import { isUuid } from "@/server/db";
import { AppError } from "@/server/errors";
import { can, tenantTx, type BusinessContext } from "@/server/context";
import { canSeeMoney } from "./orders";
import { OPEN_ORDER_STATUSES, type OrderStatus, type PaymentStatus } from "@/lib/finance";
import { isIsoDate } from "@/lib/finance/period";
import type { KuwaitAddress } from "@/lib/kuwait/areas";

/**
 * Calendar and deliveries: orders by delivery date. Everything runs in tenantTx (RLS: app.can_read_order),
 * and the same visibility is also applied in SQL: staff who only see assigned orders (preparation:
 * assigned_to, drivers: driver_id) get only theirs.
 */

export function canSeeCalendar(ctx: BusinessContext): boolean {
  return can(ctx, "orders.read") || can(ctx, "orders.read_assigned");
}

export function canSeeDeliveries(ctx: BusinessContext): boolean {
  return can(ctx, "orders.read") || can(ctx, "deliveries.read_assigned");
}

/** Statuses that take a delivery slot (same as the orders service's capacity check). */
const SCHEDULED_EXCLUDED = ["draft", "cancelled", "returned"];

function visibility(tx: Tx, ctx: BusinessContext) {
  if (can(ctx, "orders.read")) return tx`true`;
  const parts = [
    ...(can(ctx, "orders.read_assigned") ? [tx`o.assigned_to = ${ctx.userId}`] : []),
    ...(can(ctx, "deliveries.read_assigned") ? [tx`o.driver_id = ${ctx.userId}`] : []),
  ];
  if (parts.length === 0) return tx`false`;
  return parts.reduce((acc, p) => tx`(${acc} or ${p})`);
}

export interface ScheduleSettings {
  maxOrdersPerDay: number | null;
  /** 0 = Sunday … 6 = Saturday. */
  closedWeekdays: number[];
  deliverySlots: string[];
}

async function loadScheduleSettings(tx: Tx, businessId: string): Promise<ScheduleSettings> {
  const [s] = await tx<ScheduleSettings[]>`
    select max_orders_per_day, closed_weekdays, delivery_slots from app.business_settings where business_id = ${businessId}`;
  return s ?? { maxOrdersPerDay: null, closedWeekdays: [], deliverySlots: [] };
}

const ITEMS_SUMMARY = (tx: Tx) =>
  tx`(select string_agg(i.quantity || '× ' || i.name, '، ' order by i.sort) from app.order_items i where i.order_id = o.id)`;

// ---------------------------------------------------------------------------
// Calendar
// ---------------------------------------------------------------------------

export interface CalendarOrder {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  customerName: string | null;
  deliveryDate: string;
  deliverySlot: string | null;
  fulfillment: "delivery" | "pickup" | "none";
  priority: string;
  area: string | null;
  itemsSummary: string | null;
  totalMinor: number | null;
  outstandingMinor: number | null;
}

export interface UndatedOrder {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  customerName: string | null;
  orderDate: string;
}

export interface CalendarData {
  settings: ScheduleSettings;
  orders: CalendarOrder[];
  undated: { count: number; rows: UndatedOrder[] };
  /** Capacity is a business-wide figure: only shown to staff who can see every order. */
  showCapacity: boolean;
  showMoney: boolean;
}

const MAX_RANGE_DAYS = 62;

export async function getCalendar(ctx: BusinessContext, range: { from: string; to: string }): Promise<CalendarData> {
  if (!canSeeCalendar(ctx)) throw new AppError("forbidden");
  if (!isIsoDate(range.from) || !isIsoDate(range.to) || range.from > range.to) throw new AppError("validation");
  const days = (Date.parse(range.to) - Date.parse(range.from)) / 86_400_000;
  if (days > MAX_RANGE_DAYS) throw new AppError("validation", "range too long");
  const showMoney = canSeeMoney(ctx);
  return tenantTx(ctx, async (tx) => {
    const settings = await loadScheduleSettings(tx, ctx.business.id);
    const vis = visibility(tx, ctx);
    const orders = await tx<CalendarOrder[]>`
      select o.id, o.order_number, o.status, o.payment_status, o.customer_name, o.delivery_date, o.delivery_slot,
             o.fulfillment, o.priority, o.delivery_address ->> 'area' as area, ${ITEMS_SUMMARY(tx)} as items_summary,
             o.total_minor, o.outstanding_minor
      from app.orders o
      where o.business_id = ${ctx.business.id} and o.deleted_at is null
        and o.delivery_date between ${range.from} and ${range.to}
        and o.status <> all(${SCHEDULED_EXCLUDED}) and ${vis}
      order by o.delivery_date, o.delivery_slot nulls last, o.order_number
      limit 2000`;
    const open = OPEN_ORDER_STATUSES as readonly string[] as string[];
    const [{ count } = { count: 0 }] = await tx<{ count: number }[]>`
      select count(*)::int as count from app.orders o
      where o.business_id = ${ctx.business.id} and o.deleted_at is null and o.delivery_date is null
        and o.status = any(${open}) and ${vis}`;
    const undatedRows = count
      ? await tx<UndatedOrder[]>`
          select o.id, o.order_number, o.status, o.customer_name, o.order_date from app.orders o
          where o.business_id = ${ctx.business.id} and o.deleted_at is null and o.delivery_date is null
            and o.status = any(${open}) and ${vis}
          order by o.order_date, o.order_number
          limit 30`
      : [];
    return {
      settings,
      orders: showMoney ? orders : orders.map((o) => ({ ...o, totalMinor: null, outstandingMinor: null })),
      undated: { count, rows: undatedRows },
      showCapacity: can(ctx, "orders.read"),
      showMoney,
    };
  });
}

// ---------------------------------------------------------------------------
// Deliveries
// ---------------------------------------------------------------------------

export interface DeliveryRow {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  customerName: string | null;
  customerPhone: string | null;
  deliverySlot: string | null;
  fulfillment: "delivery" | "pickup";
  deliveryAddress: KuwaitAddress | null;
  recipientName: string | null;
  recipientPhone: string | null;
  giftMessage: string | null;
  isAnonymousGift: boolean;
  priority: string;
  itemsSummary: string | null;
  totalMinor: number | null;
  /** What to collect on delivery: visible to money staff and to drivers (deliveries.update). */
  outstandingMinor: number | null;
  driverId: string | null;
  driverName: string | null;
  deliveryFailedAt: Date | null;
  deliveryFailureReason: string | null;
}

export interface DeliveryDay {
  delivery: DeliveryRow[];
  pickup: DeliveryRow[];
  showMoney: boolean;
  showCollect: boolean;
}

/** Delivery and pickup orders for one day. `driver`: a member id, "none" (unassigned), or empty for all. */
export async function listDeliveries(ctx: BusinessContext, date: string, opts: { driver?: string } = {}): Promise<DeliveryDay> {
  if (!canSeeDeliveries(ctx)) throw new AppError("forbidden");
  if (!isIsoDate(date)) throw new AppError("validation");
  const showMoney = canSeeMoney(ctx);
  const showCollect = showMoney || can(ctx, "deliveries.update");
  // Only staff who see every order may filter by driver.
  const driver = can(ctx, "orders.read") ? opts.driver : undefined;
  return tenantTx(ctx, async (tx) => {
    const rows = await tx<DeliveryRow[]>`
      select o.id, o.order_number, o.status, o.payment_status, o.customer_name, o.customer_phone, o.delivery_slot, o.fulfillment,
             o.delivery_address, o.recipient_name, o.recipient_phone, o.gift_message, o.is_anonymous_gift, o.priority,
             ${ITEMS_SUMMARY(tx)} as items_summary, o.total_minor, o.outstanding_minor, o.driver_id,
             coalesce(dp.full_name, dp.email) as driver_name, o.delivery_failed_at, o.delivery_failure_reason
      from app.orders o
      left join app.profiles dp on dp.id = o.driver_id
      where o.business_id = ${ctx.business.id} and o.deleted_at is null and o.delivery_date = ${date}
        and o.fulfillment in ('delivery', 'pickup') and o.status not in ('draft', 'cancelled', 'returned')
        and ${visibility(tx, ctx)}
        ${driver === "none" ? tx`and o.driver_id is null` : isUuid(driver) ? tx`and o.driver_id = ${driver}` : tx``}
      order by coalesce(o.delivery_address ->> 'governorate', 'zz'), coalesce(o.delivery_address ->> 'area', 'zz'),
               o.delivery_slot nulls last, o.order_number
      limit 500`;
    const safe = rows.map((r) => ({
      ...r,
      totalMinor: showMoney ? r.totalMinor : null,
      outstandingMinor: showCollect ? r.outstandingMinor : null,
    }));
    return {
      delivery: safe.filter((r) => r.fulfillment === "delivery"),
      pickup: safe.filter((r) => r.fulfillment === "pickup"),
      showMoney,
      showCollect,
    };
  });
}
