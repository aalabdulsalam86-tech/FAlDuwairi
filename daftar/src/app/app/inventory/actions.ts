"use server";

import { revalidatePath } from "next/cache";
import { assertBusiness } from "@/server/context";
import { runAction } from "@/server/actions";
import { adjustStock, updateInventorySettings } from "@/server/services/inventory";

export async function adjustStockAction(raw: unknown) {
  return runAction(async () => {
    const ctx = await assertBusiness("inventory.write");
    const result = await adjustStock(ctx, raw);
    revalidatePath("/app/inventory");
    revalidatePath("/app/products", "layout");
    return result;
  });
}

export async function updateInventorySettingsAction(raw: unknown) {
  return runAction(async () => {
    const ctx = await assertBusiness("business.manage");
    const result = await updateInventorySettings(ctx, raw);
    revalidatePath("/app", "layout");
    return result;
  });
}
