import "server-only";
import { env } from "@/server/env";

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Optional idempotency key so retries never send the same email twice (Resend supports it). */
  idempotencyKey?: string;
}

/**
 * Transactional email. EMAIL_PROVIDER=console prints the message to the server log (development, tests);
 * EMAIL_PROVIDER=resend sends through the Resend HTTP API. Auth emails (verification, password reset) are
 * sent by Supabase Auth itself, configured with SMTP in the Supabase dashboard.
 */
export async function sendEmail(message: EmailMessage): Promise<{ id: string | null }> {
  const e = env();
  if (e.EMAIL_PROVIDER === "console" || !e.RESEND_API_KEY) {
    if (e.EMAIL_PROVIDER === "resend") console.warn("[daftar] RESEND_API_KEY missing: email not sent");
    // Bodies carry invitation and document links with tokens: print them only in development (SECURITY_REVIEW SR-08).
    if (process.env.NODE_ENV === "development") {
      console.info(`[daftar] email to=${message.to} subject=${JSON.stringify(message.subject)}\n${message.text}`);
    } else {
      console.warn(`[daftar] email not sent (EMAIL_PROVIDER=${e.EMAIL_PROVIDER}): subject=${JSON.stringify(message.subject)}`);
    }
    return { id: null };
  }
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${e.RESEND_API_KEY}`,
      "Content-Type": "application/json",
      ...(message.idempotencyKey ? { "Idempotency-Key": message.idempotencyKey } : {}),
    },
    body: JSON.stringify({ from: e.EMAIL_FROM, to: [message.to], subject: message.subject, html: message.html, text: message.text }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    // Never log the API key or the full body; status is enough to debug.
    throw new Error(`email provider responded ${response.status}`);
  }
  const data = (await response.json().catch(() => ({}))) as { id?: string };
  return { id: data.id ?? null };
}

/** Escapes text for the small HTML email templates. */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
