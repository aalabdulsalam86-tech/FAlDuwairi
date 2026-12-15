"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/server/actions";
import { assertUser } from "@/server/auth";
import { completeSandboxCheckout } from "@/server/services/billing";

/** Test mode only: simulates the provider by sending a signed webhook through the real webhook pipeline. */
export async function sandboxCompleteAction(raw: unknown) {
  return runAction(async () => {
    const user = await assertUser();
    const result = await completeSandboxCheckout(user.id, raw);
    revalidatePath("/app", "layout");
    return result;
  });
}
