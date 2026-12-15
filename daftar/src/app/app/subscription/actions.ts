"use server";

import { revalidatePath } from "next/cache";
import { assertBusiness } from "@/server/context";
import { runAction } from "@/server/actions";
import {
  cancelAtPeriodEnd,
  cancelScheduledChange,
  previewCheckout,
  resumeSubscription,
  scheduleChange,
  startCheckout,
} from "@/server/services/billing";

export async function previewCheckoutAction(raw: unknown) {
  return runAction(async () => {
    const ctx = await assertBusiness("billing.manage");
    return previewCheckout(ctx, raw);
  });
}

/** Creates a checkout and returns the provider's hosted page URL. The plan changes only after the webhook. */
export async function startCheckoutAction(raw: unknown) {
  return runAction(async () => {
    const ctx = await assertBusiness("billing.manage");
    return startCheckout(ctx, raw);
  });
}

export async function scheduleChangeAction(raw: unknown) {
  return runAction(async () => {
    const ctx = await assertBusiness("billing.manage");
    await scheduleChange(ctx, raw);
    revalidatePath("/app", "layout");
    return null;
  });
}

export async function cancelSubscriptionAction() {
  return runAction(async () => {
    const ctx = await assertBusiness("billing.manage");
    await cancelAtPeriodEnd(ctx);
    revalidatePath("/app", "layout");
    return null;
  });
}

export async function resumeSubscriptionAction() {
  return runAction(async () => {
    const ctx = await assertBusiness("billing.manage");
    await resumeSubscription(ctx);
    revalidatePath("/app", "layout");
    return null;
  });
}

export async function cancelScheduledChangeAction() {
  return runAction(async () => {
    const ctx = await assertBusiness("billing.manage");
    await cancelScheduledChange(ctx);
    revalidatePath("/app", "layout");
    return null;
  });
}
