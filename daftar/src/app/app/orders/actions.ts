"use server";

import { revalidatePath } from "next/cache";
import { assertBusiness } from "@/server/context";
import { runAction } from "@/server/actions";
import { changeOrderStatus, createOrder, deleteDraftOrder, recordDeliveryFailure, updateOrder } from "@/server/services/orders";
import { recordPayment, voidPayment } from "@/server/services/payments";
import { logCommunication } from "@/server/services/messages";
import { searchCustomersForOrder } from "@/server/services/customer-lookup";
import { ORDER_STATUSES, type OrderStatus } from "@/lib/finance";

export async function createOrderAction(raw: unknown) {
  return runAction(async () => {
    const ctx = await assertBusiness("orders.write");
    const result = await createOrder(ctx, raw);
    revalidatePath("/app", "layout");
    return result;
  });
}

export async function updateOrderAction(orderId: string, raw: unknown) {
  return runAction(async () => {
    const ctx = await assertBusiness("orders.write");
    const result = await updateOrder(ctx, orderId, raw);
    revalidatePath("/app", "layout");
    return result;
  });
}

export async function changeStatusAction(orderId: string, to: string, reason?: string | null) {
  return runAction(async () => {
    const ctx = await assertBusiness();
    if (!(ORDER_STATUSES as readonly string[]).includes(to)) throw new Error("invalid status");
    const result = await changeOrderStatus(ctx, orderId, to as OrderStatus, { reason });
    revalidatePath("/app", "layout");
    return result;
  });
}

export async function deleteDraftAction(orderId: string) {
  return runAction(async () => {
    const ctx = await assertBusiness("orders.write");
    await deleteDraftOrder(ctx, orderId);
    revalidatePath("/app/orders");
    return null;
  });
}

export async function deliveryFailedAction(orderId: string, reason: string) {
  return runAction(async () => {
    const ctx = await assertBusiness();
    await recordDeliveryFailure(ctx, orderId, reason);
    revalidatePath("/app", "layout");
    return null;
  });
}

export async function recordPaymentAction(raw: unknown) {
  return runAction(async () => {
    const ctx = await assertBusiness("payments.write");
    const result = await recordPayment(ctx, raw);
    revalidatePath("/app", "layout");
    return result;
  });
}

export async function voidPaymentAction(paymentId: string, reason: string) {
  return runAction(async () => {
    const ctx = await assertBusiness("payments.write");
    await voidPayment(ctx, paymentId, reason);
    revalidatePath("/app", "layout");
    return null;
  });
}

export async function logMessageAction(orderId: string | null, templateKey: string, action: "link_opened" | "copied" | "shared") {
  return runAction(async () => {
    const ctx = await assertBusiness();
    await logCommunication(ctx, orderId, templateKey, action);
    return null;
  });
}

export async function searchCustomersAction(query: string) {
  return runAction(async () => {
    const ctx = await assertBusiness("customers.read");
    return searchCustomersForOrder(ctx, query);
  });
}
