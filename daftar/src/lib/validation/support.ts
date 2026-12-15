import { z } from "zod";

/** Support tickets. Field error messages are keys of the errors messages, or of help (prefixed "contact."). */
export const ticketInputSchema = z.object({
  subject: z.string().trim().min(1, "requiredField").min(3, "contact.subjectShort").max(200, "tooLong"),
  body: z.string().trim().min(1, "requiredField").min(10, "contact.bodyShort").max(8000, "tooLong"),
});
export type TicketInput = z.infer<typeof ticketInputSchema>;

export const ticketReplySchema = z.object({
  body: z.string().trim().min(1, "requiredField").max(8000, "tooLong"),
});

export const TICKET_STATUSES = ["open", "pending", "closed"] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];
