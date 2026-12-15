import "server-only";
import { z } from "zod";
import { withSystem } from "@/server/db";
import { AppError } from "@/server/errors";
import { can, tenantTx, type BusinessContext } from "@/server/context";
import { env } from "@/server/env";
import { signedUrls, belongsToBusiness } from "@/server/storage";
import { hasFeature, type Entitlements, type Feature } from "@/lib/entitlements";
import { fieldErrors, optionalText, phoneField } from "@/lib/validation/common";
import { audit } from "./common";
import { businessEntitlements } from "@/server/documents/load";

/**
 * Mini storefront: a public catalogue page at /s/<business slug> with a "Order on WhatsApp" button.
 * No checkout and no payments. Gated by the plan feature "storefront".
 */

export const STOREFRONT_FEATURE: Feature = "storefront";

export function storefrontAvailable(ent: Entitlements): boolean {
  return hasFeature(ent, STOREFRONT_FEATURE);
}

export function storefrontUrl(slug: string): string {
  return `${env().NEXT_PUBLIC_APP_URL.replace(/\/+$/, "")}/s/${slug}`;
}

const storefrontSchema = z
  .object({
    isEnabled: z.boolean(),
    intro: optionalText(1000),
    whatsapp: phoneField,
    productIds: z.array(z.string().uuid()).max(200),
  })
  .superRefine((v, c) => {
    if (v.isEnabled && !v.whatsapp) c.addIssue({ code: "custom", path: ["whatsapp"], message: "requiredField" });
  });

export interface StorefrontSettings {
  isEnabled: boolean;
  intro: string | null;
  whatsapp: string | null;
  productIds: string[];
}

export interface StorefrontAdmin {
  settings: StorefrontSettings;
  products: { id: string; name: string; priceMinor: number }[];
  url: string;
}

export async function getStorefrontAdmin(ctx: BusinessContext): Promise<StorefrontAdmin> {
  if (!can(ctx, "business.manage")) throw new AppError("forbidden");
  return tenantTx(ctx, async (tx) => {
    const [s] = await tx<StorefrontSettings[]>`
      select is_enabled, intro, whatsapp, product_ids from app.storefronts where business_id = ${ctx.business.id}`;
    const products = await tx<StorefrontAdmin["products"]>`
      select id, name_ar as name, price_minor from app.products
      where business_id = ${ctx.business.id} and deleted_at is null and is_active
      order by name_ar limit 500`;
    return {
      settings: s ?? { isEnabled: false, intro: null, whatsapp: ctx.business.phone, productIds: [] },
      products,
      url: storefrontUrl(ctx.business.slug),
    };
  });
}

export async function saveStorefront(ctx: BusinessContext, raw: unknown): Promise<void> {
  if (!can(ctx, "business.manage")) throw new AppError("forbidden");
  if (!storefrontAvailable(ctx.entitlements)) throw new AppError("plan_feature", "storefront", { feature: "storefront" });
  const parsed = storefrontSchema.safeParse(raw);
  if (!parsed.success) throw new AppError("validation", "storefront", { fieldErrors: fieldErrors(parsed.error) });
  const input = parsed.data;
  await tenantTx(ctx, async (tx) => {
    const ids = [...new Set(input.productIds)];
    const valid = ids.length
      ? await tx<{ id: string }[]>`
          select id from app.products where business_id = ${ctx.business.id} and id = any(${ids}::uuid[]) and deleted_at is null`
      : [];
    const validSet = new Set(valid.map((v) => v.id));
    const productIds = ids.filter((id) => validSet.has(id));
    await tx`insert into app.storefronts (business_id, is_enabled, intro, whatsapp, product_ids)
      values (${ctx.business.id}, ${input.isEnabled}, ${input.intro}, ${input.whatsapp}, ${productIds}::uuid[])
      on conflict (business_id) do update set is_enabled = excluded.is_enabled, intro = excluded.intro,
        whatsapp = excluded.whatsapp, product_ids = excluded.product_ids`;
    await audit(tx, ctx, "storefront.saved", "business", ctx.business.id, { isEnabled: input.isEnabled, products: productIds.length });
  });
}

export interface PublicStorefront {
  business: { name: string; instagram: string | null; currency: string; isDemo: boolean };
  intro: string | null;
  whatsapp: string;
  products: { id: string; name: string; nameEn: string | null; description: string | null; priceMinor: number; imageUrl: string | null }[];
}

/** The public catalogue, or null (404) when the business is missing/suspended, the store is off or not in the plan. */
export async function getPublicStorefront(slug: string): Promise<PublicStorefront | null> {
  if (!/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/.test(slug)) return null;
  const data = await withSystem(async (tx) => {
    const [b] = await tx<{ id: string; name: string; instagram: string | null; currency: string; isDemo: boolean; status: string }[]>`
      select id, name, instagram, currency, is_demo, status from app.businesses where slug = ${slug} and deleted_at is null`;
    if (!b || b.status !== "active") return null;
    const [s] = await tx<StorefrontSettings[]>`
      select is_enabled, intro, whatsapp, product_ids from app.storefronts where business_id = ${b.id}`;
    if (!s?.isEnabled || !s.whatsapp) return null;
    if (!storefrontAvailable(await businessEntitlements(tx, b.id))) return null;
    const rows = s.productIds.length
      ? await tx<(PublicStorefront["products"][number] & { imagePath: string | null })[]>`
          select p.id, p.name_ar as name, nullif(p.name_en, '') as name_en, p.description, p.price_minor, p.image_path
          from unnest(${s.productIds}::uuid[]) with ordinality as sel(id, ord)
          join app.products p on p.id = sel.id
          where p.business_id = ${b.id} and p.deleted_at is null and p.is_active
          order by sel.ord`
      : [];
    return { b, s, rows };
  });
  if (!data) return null;
  const paths = data.rows.map((r) => (belongsToBusiness(r.imagePath, data.b.id) ? r.imagePath : null));
  const urls = paths.some(Boolean) ? await signedUrls(paths, 3600) : new Map<string, string>();
  return {
    business: { name: data.b.name, instagram: data.b.instagram, currency: data.b.currency, isDemo: data.b.isDemo },
    intro: data.s.intro,
    whatsapp: data.s.whatsapp!,
    products: data.rows.map(({ imagePath, ...p }) => ({ ...p, imageUrl: imagePath ? (urls.get(imagePath) ?? null) : null })),
  };
}
