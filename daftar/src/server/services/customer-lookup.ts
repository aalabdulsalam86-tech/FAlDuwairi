import "server-only";
import { tenantTx, type BusinessContext } from "@/server/context";
import { likePattern } from "./common";
import { normalizeDigits } from "@/lib/money";
import type { KuwaitAddress } from "@/lib/kuwait/areas";

export interface CustomerSuggestion {
  id: string;
  name: string;
  phone: string | null;
  preferredLanguage: "ar" | "en";
  outstandingMinor: number;
  orderCount: number;
  defaultAddress: (KuwaitAddress & { id: string; label: string | null }) | null;
}

/** Suggestions while typing a name or phone in the order form (matches phone digits anywhere). */
export async function searchCustomersForOrder(ctx: BusinessContext, query: string): Promise<CustomerSuggestion[]> {
  const q = normalizeDigits(query).trim();
  if (q.length < 2) return [];
  const digits = q.replace(/\D/g, "");
  return tenantTx(ctx, (tx) =>
    tx<CustomerSuggestion[]>`
      select c.id, c.name, c.phone, c.preferred_language,
        coalesce((select sum(o.outstanding_minor) from app.orders o where o.customer_id = c.id and o.deleted_at is null
                  and o.status not in ('draft', 'cancelled', 'returned') and o.outstanding_minor > 0), 0)::bigint as outstanding_minor,
        (select count(*)::int from app.orders o where o.customer_id = c.id and o.deleted_at is null and o.status <> 'draft') as order_count,
        (select json_build_object('id', a.id, 'label', a.label, 'governorate', a.governorate, 'area', a.area, 'block', a.block,
                'street', a.street, 'avenue', a.avenue, 'building', a.building, 'floor', a.floor, 'apartment', a.apartment,
                'paciNumber', a.paci_number, 'landmark', a.landmark, 'mapsUrl', a.maps_url, 'instructions', a.instructions)
           from app.customer_addresses a where a.customer_id = c.id order by a.is_default desc, a.created_at desc limit 1) as default_address
      from app.customers c
      where c.business_id = ${ctx.business.id} and c.deleted_at is null
        and (c.name ilike ${likePattern(q)} ${digits.length >= 3 ? tx`or c.phone like ${likePattern(digits)}` : tx``})
      order by (c.phone like ${"%" + (digits || "x") + "%"}) desc, c.updated_at desc
      limit 8`,
  );
}
