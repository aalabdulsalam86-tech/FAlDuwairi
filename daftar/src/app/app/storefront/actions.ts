"use server";

import { revalidatePath } from "next/cache";
import { assertBusiness } from "@/server/context";
import { runAction } from "@/server/actions";
import { saveStorefront } from "@/server/services/storefront";

export async function saveStorefrontAction(raw: unknown) {
  return runAction(async () => {
    const ctx = await assertBusiness("business.manage");
    await saveStorefront(ctx, raw);
    revalidatePath("/app/storefront");
    return null;
  });
}
