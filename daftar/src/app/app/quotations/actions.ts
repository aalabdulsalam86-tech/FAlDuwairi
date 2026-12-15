"use server";

import { revalidatePath } from "next/cache";
import { assertBusiness } from "@/server/context";
import { runAction } from "@/server/actions";
import {
  convertQuotation,
  createQuotation,
  markQuotationSent,
  recordQuotationDecision,
  updateQuotation,
} from "@/server/services/quotations";

export async function createQuotationAction(raw: unknown) {
  return runAction(async () => {
    const ctx = await assertBusiness("invoices.write");
    const result = await createQuotation(ctx, raw);
    revalidatePath("/app/quotations");
    return result;
  });
}

export async function updateQuotationAction(id: string, raw: unknown) {
  return runAction(async () => {
    const ctx = await assertBusiness("invoices.write");
    await updateQuotation(ctx, id, raw);
    revalidatePath("/app/quotations", "layout");
    return null;
  });
}

export async function markQuotationSentAction(id: string) {
  return runAction(async () => {
    const ctx = await assertBusiness("invoices.write");
    await markQuotationSent(ctx, id);
    revalidatePath("/app/quotations", "layout");
    return null;
  });
}

export async function recordQuotationDecisionAction(id: string, decision: string) {
  return runAction(async () => {
    const ctx = await assertBusiness("invoices.write");
    await recordQuotationDecision(ctx, id, decision);
    revalidatePath("/app/quotations", "layout");
    return null;
  });
}

export async function convertQuotationAction(id: string) {
  return runAction(async () => {
    const ctx = await assertBusiness("invoices.write");
    const result = await convertQuotation(ctx, id);
    revalidatePath("/app", "layout");
    return result;
  });
}
