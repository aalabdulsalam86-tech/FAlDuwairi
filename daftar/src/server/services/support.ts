import "server-only";
import { isUuid } from "@/server/db";
import { AppError } from "@/server/errors";
import { tenantTx, type BusinessContext } from "@/server/context";
import { rateLimit } from "@/server/rate-limit";
import { hasFeature } from "@/lib/entitlements";
import { fieldErrors } from "@/lib/validation/common";
import { ticketInputSchema, ticketReplySchema, type TicketStatus } from "@/lib/validation/support";

/**
 * In-app help & support for members. Tickets belong to the user who opened them (RLS: support_tickets_own),
 * carry the business they were opened from, and are answered by platform staff in /admin/support.
 */

export interface TicketListRow {
  id: string;
  subject: string;
  status: TicketStatus;
  priority: "normal" | "high";
  createdAt: Date;
  updatedAt: Date;
  messages: number;
  lastStaffReplyAt: Date | null;
}

export interface TicketMessage {
  id: string;
  body: string;
  isStaff: boolean;
  createdAt: Date;
  authorName: string | null;
}

export interface TicketDetail extends Omit<TicketListRow, "messages" | "lastStaffReplyAt"> {
  thread: TicketMessage[];
}

function invalid(error: import("zod").ZodError): never {
  throw new AppError("validation", "invalid support input", { fieldErrors: fieldErrors(error) });
}

export async function createTicket(ctx: BusinessContext, raw: unknown): Promise<{ id: string }> {
  const parsed = ticketInputSchema.safeParse(raw);
  if (!parsed.success) invalid(parsed.error);
  await rateLimit(`support:create:${ctx.userId}`, 5, 3600);
  const priority = hasFeature(ctx.entitlements, "priority_support") && !ctx.business.isDemo ? "high" : "normal";
  return tenantTx(ctx, async (tx) => {
    const [ticket] = await tx<{ id: string }[]>`
      insert into app.support_tickets (business_id, user_id, subject, priority)
      values (${ctx.business.id}, ${ctx.userId}, ${parsed.data.subject}, ${priority})
      returning id`;
    await tx`insert into app.support_messages (ticket_id, author_id, is_staff, body)
      values (${ticket!.id}, ${ctx.userId}, false, ${parsed.data.body})`;
    return { id: ticket!.id };
  });
}

export async function listMyTickets(ctx: BusinessContext): Promise<TicketListRow[]> {
  return tenantTx(ctx, (tx) => tx<TicketListRow[]>`
    select t.id, t.subject, t.status, t.priority, t.created_at, t.updated_at,
           (select count(*)::int from app.support_messages m where m.ticket_id = t.id) as messages,
           (select max(m.created_at) from app.support_messages m where m.ticket_id = t.id and m.is_staff) as last_staff_reply_at
    from app.support_tickets t
    where t.user_id = ${ctx.userId}
    order by t.updated_at desc
    limit 50`);
}

export async function getMyTicket(ctx: BusinessContext, ticketId: string): Promise<TicketDetail | null> {
  if (!isUuid(ticketId)) return null;
  return tenantTx(ctx, async (tx) => {
    const [ticket] = await tx<Omit<TicketDetail, "thread">[]>`
      select id, subject, status, priority, created_at, updated_at from app.support_tickets
      where id = ${ticketId} and user_id = ${ctx.userId}`;
    if (!ticket) return null;
    // Staff names are not shown to members; the UI labels staff messages as "Daftar support".
    const thread = await tx<TicketMessage[]>`
      select id, body, is_staff, created_at, null::text as author_name from app.support_messages
      where ticket_id = ${ticketId} order by created_at`;
    return { ...ticket, thread };
  });
}

export async function replyToMyTicket(ctx: BusinessContext, ticketId: string, raw: unknown): Promise<void> {
  if (!isUuid(ticketId)) throw new AppError("not_found");
  const parsed = ticketReplySchema.safeParse(raw);
  if (!parsed.success) invalid(parsed.error);
  await rateLimit(`support:reply:${ctx.userId}`, 30, 3600);
  await tenantTx(ctx, async (tx) => {
    const [ticket] = await tx<{ id: string }[]>`select id from app.support_tickets
      where id = ${ticketId} and user_id = ${ctx.userId} for update`;
    if (!ticket) throw new AppError("not_found");
    await tx`insert into app.support_messages (ticket_id, author_id, is_staff, body)
      values (${ticketId}, ${ctx.userId}, false, ${parsed.data.body})`;
    // A member's reply (re)opens the ticket for staff.
    await tx`update app.support_tickets set status = 'open' where id = ${ticketId}`;
  });
}

export async function closeMyTicket(ctx: BusinessContext, ticketId: string): Promise<void> {
  if (!isUuid(ticketId)) throw new AppError("not_found");
  await tenantTx(ctx, async (tx) => {
    const rows = await tx`update app.support_tickets set status = 'closed'
      where id = ${ticketId} and user_id = ${ctx.userId} and status <> 'closed' returning id`;
    if (rows.length === 0) throw new AppError("invalid_state");
  });
}
