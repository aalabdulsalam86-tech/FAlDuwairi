"use server";

import { revalidatePath } from "next/cache";
import { assertBusiness } from "@/server/context";
import { runAction } from "@/server/actions";
import { closeMyTicket, createTicket, replyToMyTicket } from "@/server/services/support";

export async function createTicketAction(raw: unknown) {
  return runAction(async () => {
    const ctx = await assertBusiness();
    const result = await createTicket(ctx, raw);
    revalidatePath("/app/help");
    return result;
  });
}

export async function replyTicketAction(ticketId: string, raw: unknown) {
  return runAction(async () => {
    const ctx = await assertBusiness();
    await replyToMyTicket(ctx, ticketId, raw);
    revalidatePath(`/app/help/tickets/${ticketId}`);
    return null;
  });
}

export async function closeTicketAction(ticketId: string) {
  return runAction(async () => {
    const ctx = await assertBusiness();
    await closeMyTicket(ctx, ticketId);
    revalidatePath("/app/help");
    return null;
  });
}
