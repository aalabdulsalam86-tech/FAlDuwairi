import { z } from "zod";
import { isEmail } from "./customer";

/** Roles an owner can give through an invitation or a role change. Ownership is never handed out here. */
export const INVITABLE_ROLES = ["manager", "sales", "preparation", "driver", "accountant"] as const;
export type InvitableRole = (typeof INVITABLE_ROLES)[number];

export const INVITE_TTL_DAYS = 7;

export function isInvitableRole(value: unknown): value is InvitableRole {
  return typeof value === "string" && (INVITABLE_ROLES as readonly string[]).includes(value);
}

export const inviteSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, "requiredField")
    .refine((v) => isEmail(v), "invalidEmail"),
  role: z.enum(INVITABLE_ROLES, "requiredField"),
});
export type InviteInput = z.infer<typeof inviteSchema>;

/** Invitation tokens are 32 random bytes in base64url (see newPublicToken). */
export function isInviteToken(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
}

/** "sara@example.com" → "s***@example.com" (shown to whoever holds the link). */
export function maskEmail(email: string): string {
  const at = email.indexOf("@");
  if (at <= 0) return "***";
  return `${email.slice(0, 1)}***${email.slice(at)}`;
}

export function sameEmail(a: string | null | undefined, b: string | null | undefined): boolean {
  return Boolean(a && b && a.trim().toLowerCase() === b.trim().toLowerCase());
}
