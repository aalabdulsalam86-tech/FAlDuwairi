import { db } from "./db";

/** Inserts a catalogue product directly (for journeys that are not about the product form). Money in minor units. */
export async function seedProduct(
  businessId: string,
  p: { name: string; priceMinor: number; costMinor?: number | null; trackInventory?: boolean; stock?: number },
): Promise<string> {
  const [row] = await db()<{ id: string }[]>`
    insert into app.products (business_id, name_ar, price_minor, cost_minor, track_inventory, stock_quantity)
    values (${businessId}, ${p.name}, ${p.priceMinor}, ${p.costMinor ?? null}, ${p.trackInventory ?? false}, ${p.stock ?? 0})
    returning id`;
  return row!.id;
}

/** The business's current usage period ("YYYY-MM" in its own time zone), as the order service computes it. */
export async function currentPeriod(businessId: string): Promise<string> {
  const [row] = await db()<{ period: string }[]>`
    select to_char(now() at time zone b.timezone, 'YYYY-MM') as period from app.businesses b where b.id = ${businessId}`;
  return row!.period;
}

/** Sets this month's counted orders (e.g. to sit just under a plan limit without creating 19 orders). */
export async function setOrderUsage(businessId: string, value: number): Promise<void> {
  const period = await currentPeriod(businessId);
  await db()`insert into app.usage_counters (business_id, metric, period, value) values (${businessId}, 'orders', ${period}, ${value})
    on conflict (business_id, metric, period) do update set value = excluded.value`;
}

export async function orderUsage(businessId: string): Promise<number> {
  const period = await currentPeriod(businessId);
  const [row] = await db()<{ value: number }[]>`
    select value from app.usage_counters where business_id = ${businessId} and metric = 'orders' and period = ${period}`;
  return row?.value ?? 0;
}
