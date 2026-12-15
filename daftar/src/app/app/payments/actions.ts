"use server";

import { assertBusiness } from "@/server/context";
import { runAction } from "@/server/actions";
import { listOrders } from "@/server/services/orders";
import type { OrderStatus } from "@/lib/finance";

export interface PayableOrder {
  id: string;
  orderNumber: string;
  customerName: string | null;
  status: OrderStatus;
  orderDate: string;
  totalMinor: number | null;
  outstandingMinor: number | null;
}

/** Orders that still have something to pay, for the "Record payment" quick action. */
export async function searchPayableOrdersAction(query: string) {
  return runAction(async (): Promise<PayableOrder[]> => {
    const ctx = await assertBusiness("payments.write");
    const page = await listOrders(ctx, { q: String(query ?? "").slice(0, 80), attention: "unpaid", sort: "outstanding", pageSize: 8 });
    return page.rows.map((r) => ({
      id: r.id,
      orderNumber: r.orderNumber,
      customerName: r.customerName,
      status: r.status,
      orderDate: r.orderDate,
      totalMinor: r.totalMinor,
      outstandingMinor: r.outstandingMinor,
    }));
  });
}
