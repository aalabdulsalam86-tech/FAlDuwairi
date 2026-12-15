import "server-only";
import { can, tenantTx, type BusinessContext } from "@/server/context";
import { canSeeCosts, listAssignees } from "./orders";
import { businessToday } from "./common";

export interface OrderFormData {
  products: {
    id: string;
    name: string;
    priceMinor: number;
    costMinor: number | null;
    variants: { id: string; name: string; priceMinor: number | null; costMinor: number | null }[];
  }[];
  zones: { governorate: string; area: string | null; feeMinor: number }[];
  slots: string[];
  assignees: { userId: string; name: string; role: string }[];
  today: string;
}

/** Everything the order form needs, in one round trip. Costs are stripped for roles that may not see them. */
export async function getOrderFormData(ctx: BusinessContext): Promise<OrderFormData> {
  const showCosts = canSeeCosts(ctx);
  const english = ctx.profile.locale === "en";
  const data = await tenantTx(ctx, async (tx) => {
    const products = await tx<OrderFormData["products"]>`
      select p.id, ${english ? tx`coalesce(nullif(p.name_en, ''), p.name_ar)` : tx`p.name_ar`} as name, p.price_minor, p.cost_minor,
        coalesce((select json_agg(json_build_object('id', v.id, 'name', v.name, 'priceMinor', v.price_minor, 'costMinor', v.cost_minor) order by v.sort, v.name)
                  from app.product_variants v where v.product_id = p.id and v.is_active), '[]'::json) as variants
      from app.products p
      where p.business_id = ${ctx.business.id} and p.deleted_at is null and p.is_active
      order by p.name_ar limit 500`;
    const zones = await tx<OrderFormData["zones"]>`
      select governorate, area, fee_minor from app.delivery_zones where business_id = ${ctx.business.id} and is_active`;
    const [settings] = await tx<{ deliverySlots: string[] }[]>`
      select delivery_slots from app.business_settings where business_id = ${ctx.business.id}`;
    return { products, zones, slots: settings?.deliverySlots ?? [] };
  });
  const assignees = can(ctx, "orders.write") ? await listAssignees(ctx) : [];
  if (!showCosts) {
    for (const p of data.products) {
      p.costMinor = null;
      for (const v of p.variants) v.costMinor = null;
    }
  }
  return { ...data, assignees, today: businessToday(ctx) };
}
