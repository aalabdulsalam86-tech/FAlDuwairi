"use server";

import { revalidatePath } from "next/cache";
import { assertBusiness } from "@/server/context";
import { runAction } from "@/server/actions";
import { AppError } from "@/server/errors";
import { issueInvoice, listInvoiceableOrders, reissueInvoice, voidInvoice } from "@/server/services/invoices";
import { createPublicLink, ensurePublicLink, listPublicLinks, revokePublicLink } from "@/server/services/public-pages";
import { linkExpirySchema, publicResourceSchema } from "@/lib/validation/invoice";

function resourceType(raw: unknown) {
  const parsed = publicResourceSchema.safeParse(raw);
  if (!parsed.success) throw new AppError("validation");
  return parsed.data;
}

export async function issueInvoiceAction(orderId: string) {
  return runAction(async () => {
    const ctx = await assertBusiness("invoices.write");
    const result = await issueInvoice(ctx, orderId);
    revalidatePath("/app", "layout");
    return result;
  });
}

export async function voidInvoiceAction(invoiceId: string, reason: string) {
  return runAction(async () => {
    const ctx = await assertBusiness("invoices.write");
    await voidInvoice(ctx, invoiceId, reason);
    revalidatePath("/app", "layout");
    return null;
  });
}

export async function reissueInvoiceAction(invoiceId: string, reason: string) {
  return runAction(async () => {
    const ctx = await assertBusiness("invoices.write");
    const result = await reissueInvoice(ctx, invoiceId, reason);
    revalidatePath("/app", "layout");
    return result;
  });
}

export async function searchInvoiceableOrdersAction(query: string) {
  return runAction(async () => {
    const ctx = await assertBusiness("invoices.write");
    return listInvoiceableOrders(ctx, typeof query === "string" ? query.slice(0, 100) : "");
  });
}

export async function createPublicLinkAction(type: string, resourceId: string, expiry: string) {
  return runAction(async () => {
    const ctx = await assertBusiness("invoices.write");
    const days = linkExpirySchema.safeParse(expiry);
    if (!days.success) throw new AppError("validation");
    const result = await createPublicLink(ctx, resourceType(type), resourceId, days.data);
    revalidatePath("/app", "layout");
    return result;
  });
}

/** Returns the current customer link, creating one (no expiry) when none can be shown. */
export async function ensurePublicLinkAction(type: string, resourceId: string) {
  return runAction(async () => {
    const ctx = await assertBusiness("invoices.write");
    const url = await ensurePublicLink(ctx, resourceType(type), resourceId);
    revalidatePath("/app", "layout");
    return { url };
  });
}

export async function revokePublicLinkAction(type: string, linkId: string) {
  return runAction(async () => {
    const ctx = await assertBusiness("invoices.write");
    await revokePublicLink(ctx, resourceType(type), linkId);
    revalidatePath("/app", "layout");
    return null;
  });
}

/** Active links of a resource, for dialogs that manage them outside the document page. */
export async function listPublicLinksAction(type: string, resourceId: string) {
  return runAction(async () => {
    const ctx = await assertBusiness("invoices.read");
    const rows = await listPublicLinks(ctx, resourceType(type), resourceId);
    return rows.map((l) => ({
      id: l.id,
      url: l.url,
      createdAt: l.createdAt.toISOString(),
      expiresAt: l.expiresAt?.toISOString() ?? null,
      lastAccessedAt: l.lastAccessedAt?.toISOString() ?? null,
    }));
  });
}
