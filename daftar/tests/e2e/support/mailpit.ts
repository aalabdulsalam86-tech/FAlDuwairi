import { e2eEnv } from "./env";

interface MailpitSummary {
  ID: string;
  Subject: string;
  To: { Address: string }[];
  Created: string;
}

/** Waits for the newest email to `to` (Mailpit captures all local Supabase Auth and app emails). */
export async function waitForEmail(to: string, { timeoutMs = 20_000, subject }: { timeoutMs?: number; subject?: RegExp } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await fetch(`${e2eEnv.mailpitUrl}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`);
    if (res.ok) {
      const data = (await res.json()) as { messages: MailpitSummary[] };
      const match = data.messages.find((m) => !subject || subject.test(m.Subject));
      if (match) {
        const full = await fetch(`${e2eEnv.mailpitUrl}/api/v1/message/${match.ID}`);
        return (await full.json()) as { Subject: string; HTML: string; Text: string };
      }
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`no email to ${to} within ${timeoutMs} ms`);
}

/** First link in an email body whose URL matches `pattern`. */
export function linkFrom(email: { HTML: string; Text: string }, pattern: RegExp): string {
  const links = [...`${email.HTML} ${email.Text}`.matchAll(/https?:\/\/[^\s"'<>]+/g)].map((m) => m[0].replaceAll("&amp;", "&"));
  const link = links.find((l) => pattern.test(l));
  if (!link) throw new Error(`no link matching ${pattern} in email`);
  return link;
}
