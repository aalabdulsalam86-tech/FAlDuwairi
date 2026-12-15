import "server-only";
import { cookies } from "next/headers";
import { AppError } from "@/server/errors";
import { pgCode, pgConstraint, withUser } from "@/server/db";
import { BUSINESS_COOKIE, can, tenantTx, type BusinessContext } from "@/server/context";
import type { SessionUser } from "@/server/auth";
import { belongsToBusiness, newObjectPath, removeObjects, signedUrl, uploadObject } from "@/server/storage";
import { rateLimit } from "@/server/rate-limit";
import { audit } from "@/server/services/common";
import { saveTemplate } from "@/server/services/messages";
import { hasFeature } from "@/lib/entitlements";
import { isLocale, LOCALE_COOKIE } from "@/i18n/config";
import {
  businessProfileSchema,
  deleteBusinessSchema,
  deliverySettingsSchema,
  detectImageType,
  invoiceSettingsSchema,
  LOGO_MAX_BYTES,
  profileSchema,
  templateSchema,
} from "@/lib/validation/settings";
import { FlowError, parseInput } from "./account";

/* -------------------------------------------------------------------------------------------------
 * Reading
 * -----------------------------------------------------------------------------------------------*/

export interface BusinessSettings {
  business: {
    name: string;
    slug: string;
    category: string;
    channels: string[];
    phone: string | null;
    instagram: string | null;
    address: string | null;
    orderPrefix: string;
    country: string;
    currency: string;
    timezone: string;
    logoPath: string | null;
    logoUrl: string | null;
  };
  settings: {
    invoicePrefix: string;
    invoiceLanguage: "ar" | "en" | "bilingual";
    invoiceTheme: "classic" | "minimal" | "bold";
    invoiceTerms: string | null;
    invoiceFooter: string | null;
    invoiceDueDays: number;
    paymentInstructions: string | null;
    showInvoiceQr: boolean;
    stockDeductOn: "confirmed" | "completed";
    maxOrdersPerDay: number | null;
    closedWeekdays: number[];
    deliverySlots: string[];
    inventoryEnabled: boolean;
  };
  zones: { id: string; governorate: string; area: string | null; feeMinor: number; isActive: boolean }[];
}

export async function getBusinessSettings(ctx: BusinessContext): Promise<BusinessSettings> {
  if (!can(ctx, "business.manage")) throw new AppError("forbidden");
  const data = await tenantTx(ctx, async (tx) => {
    const [b] = await tx<(Omit<BusinessSettings["business"], "logoUrl" | "channels"> & { salesChannels: string[] })[]>`
      select name, slug, category, sales_channels, phone, instagram, address, order_prefix, country, currency, timezone, logo_path
      from app.businesses where id = ${ctx.business.id}`;
    const [s] = await tx<BusinessSettings["settings"][]>`
      select invoice_prefix, invoice_language, invoice_theme, invoice_terms, invoice_footer, invoice_due_days, payment_instructions,
             show_invoice_qr, stock_deduct_on, max_orders_per_day, closed_weekdays, delivery_slots, inventory_enabled
      from app.business_settings where business_id = ${ctx.business.id}`;
    const zones = await tx<BusinessSettings["zones"]>`
      select id, governorate, area, fee_minor, is_active from app.delivery_zones
      where business_id = ${ctx.business.id} order by governorate, area nulls first`;
    return { b, s, zones };
  });
  if (!data.b || !data.s) throw new AppError("not_found");
  const { salesChannels, ...rest } = data.b;
  return {
    business: { ...rest, channels: salesChannels, logoUrl: await signedUrl(rest.logoPath) },
    settings: data.s,
    zones: data.zones,
  };
}

/* -------------------------------------------------------------------------------------------------
 * Business profile and logo
 * -----------------------------------------------------------------------------------------------*/

export async function updateBusinessProfile(ctx: BusinessContext, raw: unknown): Promise<null> {
  if (!can(ctx, "business.manage")) throw new AppError("forbidden");
  const input = parseInput(businessProfileSchema(ctx.business.country), raw);
  try {
    await tenantTx(ctx, async (tx) => {
      const [before] = await tx<{ name: string; slug: string; orderPrefix: string }[]>`
        select name, slug, order_prefix from app.businesses where id = ${ctx.business.id}`;
      await tx`update app.businesses set name = ${input.name}, slug = ${input.slug}, category = ${input.category},
        sales_channels = ${input.channels}, phone = ${input.phone}, instagram = ${input.instagram}, address = ${input.address},
        order_prefix = ${input.orderPrefix}
        where id = ${ctx.business.id}`;
      await audit(tx, ctx, "settings.business_updated", "business", ctx.business.id, {
        slugChanged: before?.slug !== input.slug,
        nameChanged: before?.name !== input.name,
        prefixChanged: before?.orderPrefix !== input.orderPrefix,
      });
    });
  } catch (error) {
    if (pgCode(error) === "23505" && pgConstraint(error) === "businesses_slug_key") {
      throw new AppError("validation", "slug", { fieldErrors: { slug: "slugTaken" } });
    }
    throw error;
  }
  return null;
}

/** Validates an uploaded logo by size and by its bytes (magic numbers), never by name or browser type. */
export async function readLogo(file: unknown): Promise<{ bytes: Uint8Array; mime: string; ext: string } | null> {
  if (!(file instanceof File) || file.size === 0) return null;
  if (file.size > LOGO_MAX_BYTES) throw new AppError("validation", "logo", { fieldErrors: { logo: "logoTooLarge" } });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = detectImageType(bytes);
  if (!type) throw new AppError("validation", "logo", { fieldErrors: { logo: "logoType" } });
  return { bytes, mime: type.mime, ext: type.ext };
}

/** Stores a checked logo at `${businessId}/logo/<uuid>.<ext>` and returns its path. */
export async function storeLogo(businessId: string, logo: { bytes: Uint8Array; mime: string; ext: string }): Promise<string> {
  const path = newObjectPath(businessId, "logo", logo.ext);
  await uploadObject(path, logo.bytes, logo.mime);
  return path;
}

export async function updateBusinessLogo(ctx: BusinessContext, file: unknown): Promise<{ logoUrl: string | null }> {
  if (!can(ctx, "business.manage")) throw new AppError("forbidden");
  await rateLimit(`logo:${ctx.business.id}`, 20, 3600);
  const logo = await readLogo(file);
  if (!logo) throw new AppError("validation", "logo", { fieldErrors: { logo: "requiredField" } });
  const path = await storeLogo(ctx.business.id, logo);
  const old = await tenantTx(ctx, async (tx) => {
    const [row] = await tx<{ logoPath: string | null }[]>`select logo_path from app.businesses where id = ${ctx.business.id}`;
    await tx`update app.businesses set logo_path = ${path} where id = ${ctx.business.id}`;
    await audit(tx, ctx, "settings.logo_updated", "business", ctx.business.id);
    return row?.logoPath ?? null;
  });
  if (belongsToBusiness(old, ctx.business.id)) await removeObjects([old]);
  return { logoUrl: await signedUrl(path) };
}

export async function removeBusinessLogo(ctx: BusinessContext): Promise<null> {
  if (!can(ctx, "business.manage")) throw new AppError("forbidden");
  const old = await tenantTx(ctx, async (tx) => {
    const [row] = await tx<{ logoPath: string | null }[]>`select logo_path from app.businesses where id = ${ctx.business.id}`;
    await tx`update app.businesses set logo_path = null where id = ${ctx.business.id}`;
    await audit(tx, ctx, "settings.logo_removed", "business", ctx.business.id);
    return row?.logoPath ?? null;
  });
  if (belongsToBusiness(old, ctx.business.id)) await removeObjects([old]);
  return null;
}

/* -------------------------------------------------------------------------------------------------
 * Orders & delivery, invoices, WhatsApp templates
 * -----------------------------------------------------------------------------------------------*/

export async function updateDeliverySettings(ctx: BusinessContext, raw: unknown): Promise<null> {
  if (!can(ctx, "business.manage")) throw new AppError("forbidden");
  const input = parseInput(deliverySettingsSchema(ctx.business.currency), raw);
  await tenantTx(ctx, async (tx) => {
    await tx`update app.business_settings set delivery_slots = ${input.slots}, max_orders_per_day = ${input.maxOrdersPerDay},
      closed_weekdays = ${input.closedWeekdays}, stock_deduct_on = ${input.stockDeductOn}
      where business_id = ${ctx.business.id}`;
    // Zones are a small table edited as a whole; orders keep their own fee and address snapshot.
    await tx`delete from app.delivery_zones where business_id = ${ctx.business.id}`;
    if (input.zones.length > 0) {
      await tx`insert into app.delivery_zones ${tx(
        input.zones.map((z) => ({ business_id: ctx.business.id, governorate: z.governorate, area: z.area, fee_minor: z.feeMinor, is_active: z.isActive })),
      )}`;
    }
    await audit(tx, ctx, "settings.delivery_updated", "business", ctx.business.id, { zones: input.zones.length, slots: input.slots.length });
  });
  return null;
}

export async function updateInvoiceSettings(ctx: BusinessContext, raw: unknown): Promise<null> {
  if (!can(ctx, "business.manage")) throw new AppError("forbidden");
  const input = parseInput(invoiceSettingsSchema, raw);
  if (input.invoiceTheme !== "classic" && !hasFeature(ctx.entitlements, "invoice_themes")) {
    throw new AppError("plan_feature", "invoice_themes", { feature: "invoice_themes" });
  }
  await tenantTx(ctx, async (tx) => {
    await tx`update app.business_settings set invoice_prefix = ${input.invoicePrefix}, invoice_language = ${input.invoiceLanguage},
      invoice_theme = ${input.invoiceTheme}, invoice_terms = ${input.invoiceTerms}, invoice_footer = ${input.invoiceFooter},
      payment_instructions = ${input.paymentInstructions}, invoice_due_days = ${input.invoiceDueDays}, show_invoice_qr = ${input.showInvoiceQr}
      where business_id = ${ctx.business.id}`;
    await audit(tx, ctx, "settings.invoices_updated", "business", ctx.business.id);
  });
  return null;
}

export async function saveTemplateSetting(ctx: BusinessContext, raw: unknown): Promise<null> {
  if (!can(ctx, "business.manage")) throw new AppError("forbidden");
  const input = parseInput(templateSchema, raw);
  await saveTemplate(ctx, input.key, input.language, input.body);
  return null;
}

/* -------------------------------------------------------------------------------------------------
 * Personal profile
 * -----------------------------------------------------------------------------------------------*/

export async function updateProfile(user: SessionUser, raw: unknown): Promise<{ locale: "ar" | "en"; theme: string }> {
  const input = parseInput(profileSchema, raw);
  await withUser(user.id, async (tx) => {
    await tx`update app.profiles set full_name = ${input.fullName}, locale = ${input.locale}, theme = ${input.theme} where id = ${user.id}`;
  });
  const store = await cookies();
  if (isLocale(input.locale) && store.get(LOCALE_COOKIE)?.value !== input.locale) {
    store.set(LOCALE_COOKIE, input.locale, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  }
  return { locale: input.locale, theme: input.theme };
}

/* -------------------------------------------------------------------------------------------------
 * Danger zone: delete a business (owner only, soft delete)
 * -----------------------------------------------------------------------------------------------*/

export async function deleteBusiness(ctx: BusinessContext, raw: unknown): Promise<{ redirectTo: string }> {
  if (ctx.role !== "owner" || ctx.business.ownerId !== ctx.userId || !can(ctx, "business.delete")) throw new AppError("forbidden");
  if (ctx.business.isDemo) throw new AppError("invalid_state", "demo");
  await rateLimit(`business:delete:${ctx.userId}`, 5, 3600);
  const { confirmation } = parseInput(deleteBusinessSchema, raw);
  if (confirmation.toLowerCase() !== ctx.business.slug) {
    throw new FlowError("confirmation_mismatch", { confirmation: "confirmationMismatch" });
  }
  // Soft delete under RLS (business.manage): orders, payments and invoices stay in the database.
  await tenantTx(ctx, async (tx) => {
    await audit(tx, ctx, "business.deleted", "business", ctx.business.id, { reason: "owner_request" });
    await tx`update app.businesses set deleted_at = now(), status = 'suspended', suspended_reason = 'deleted_by_owner'
      where id = ${ctx.business.id} and owner_id = ${ctx.userId} and deleted_at is null`;
    await tx`update app.profiles set last_business_id = null where id = ${ctx.userId} and last_business_id = ${ctx.business.id}`;
  });
  (await cookies()).delete(BUSINESS_COOKIE);
  const remaining = ctx.memberships.filter((m) => m.id !== ctx.business.id && !m.isDemo);
  return { redirectTo: remaining.length > 0 ? "/app/dashboard" : "/onboarding" };
}
