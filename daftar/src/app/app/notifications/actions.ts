"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { assertBusiness } from "@/server/context";
import { runAction } from "@/server/actions";
import {
  markAllNotificationsRead,
  markNotificationRead,
  saveNotificationPreferences,
  type NotificationPreference,
} from "@/server/services/notifications";

/** Opens a notification: marks it read, then goes to what it points at (a same-site path) or back to the list. */
export async function openNotificationAction(id: string): Promise<void> {
  const ctx = await assertBusiness();
  let target = "/app/notifications";
  try {
    const { link } = await markNotificationRead(ctx, id);
    if (link) target = link;
  } catch {
    // Unknown or someone else's notification: stay on the list.
  }
  revalidatePath("/app", "layout");
  redirect(target);
}

export async function markNotificationReadAction(id: string) {
  return runAction(async () => {
    const ctx = await assertBusiness();
    await markNotificationRead(ctx, id);
    revalidatePath("/app", "layout");
    return true;
  });
}

export async function markAllNotificationsReadAction() {
  return runAction(async () => {
    const ctx = await assertBusiness();
    const result = await markAllNotificationsRead(ctx);
    revalidatePath("/app", "layout");
    return result;
  });
}

export async function saveNotificationPreferencesAction(preferences: NotificationPreference[]) {
  return runAction(async () => {
    const ctx = await assertBusiness();
    return saveNotificationPreferences(ctx, preferences);
  });
}
