/**
 * Checks the external services Daftar sends to, with the credentials in the environment. Nothing here changes data.
 *
 *   npm run check:integrations -- sentry               sends one test error to SENTRY_DSN, prints the HTTP status
 *   npm run check:integrations -- email-dns <domain>    SPF, DKIM (Resend) and DMARC records; Resend's own domain
 *                                                       status when RESEND_API_KEY is set
 *   npm run check:integrations -- email-send <to>       sends one test email through EMAIL_PROVIDER (a real email:
 *                                                       use your own address)
 *
 * The npm script loads .env.local. For production values, run with the production variables in the environment
 * (for example `vercel env pull .env.production.local` and `--env-file=.env.production.local`), never commit them.
 */
import { resolveNs, resolveTxt } from "node:dns/promises";
import { buildEnvelope, parseDsn, sendEnvelope } from "@/lib/monitoring";

type Check = { name: string; ok: boolean; detail: string };

function print(checks: Check[]): never {
  for (const c of checks) console.log(`${c.ok ? "PASS" : "FAIL"}  ${c.name}: ${c.detail}`);
  process.exit(checks.every((c) => c.ok) ? 0 : 1);
}

async function txt(name: string): Promise<string[]> {
  try {
    return (await resolveTxt(name)).map((parts) => parts.join(""));
  } catch {
    return [];
  }
}

async function sentry(): Promise<Check[]> {
  const parsed = parseDsn(process.env.SENTRY_DSN);
  if (!parsed) return [{ name: "SENTRY_DSN", ok: false, detail: "not set or not a valid DSN" }];
  const eventId = crypto.randomUUID().replace(/-/g, "");
  const body = buildEnvelope(new Error("Daftar integration check (safe to ignore)"), { routePath: "/scripts/check-integrations" }, {
    dsn: parsed.dsn,
    environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? "development",
    eventId,
  });
  try {
    const status = await sendEnvelope(parsed, body, 10_000);
    return [{
      name: "Sentry envelope",
      ok: status === 200,
      detail: status === 200 ? `accepted (HTTP 200), event ${eventId}: look for it in the project's Issues` : `HTTP ${status}`,
    }];
  } catch (error) {
    return [{ name: "Sentry envelope", ok: false, detail: (error as Error).message }];
  }
}

async function emailDns(domain: string | undefined): Promise<Check[]> {
  if (!domain || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain)) return [{ name: "domain", ok: false, detail: "give the sending domain, e.g. daftar.example" }];
  const checks: Check[] = [];
  // If the domain's own name servers cannot be looked up, DNS is unreachable from here: say so instead of
  // reporting every record as missing.
  try {
    await resolveNs(domain);
  } catch (error) {
    return [{ name: "DNS", ok: false, detail: `cannot look up ${domain} from this machine (${(error as NodeJS.ErrnoException).code}); run the check elsewhere` }];
  }
  // Resend sends from a "send" subdomain (its MAIL FROM) and signs with the "resend" DKIM selector.
  const spf = [...(await txt(`send.${domain}`)), ...(await txt(domain))].filter((r) => r.startsWith("v=spf1"));
  checks.push({ name: "SPF", ok: spf.length > 0, detail: spf[0] ?? `no v=spf1 record on send.${domain} or ${domain}` });
  const dkim = (await txt(`resend._domainkey.${domain}`)).filter((r) => r.includes("p="));
  checks.push({ name: "DKIM", ok: dkim.length > 0, detail: dkim.length ? `resend._domainkey.${domain} has a public key` : `no key at resend._domainkey.${domain}` });
  const dmarc = (await txt(`_dmarc.${domain}`)).filter((r) => r.startsWith("v=DMARC1"));
  checks.push({ name: "DMARC", ok: dmarc.length > 0, detail: dmarc[0] ?? `no v=DMARC1 record on _dmarc.${domain}` });
  const key = process.env.RESEND_API_KEY;
  if (key) {
    try {
      const response = await fetch("https://api.resend.com/domains", { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(10_000) });
      const json = (await response.json()) as { data?: { name: string; status: string }[] };
      const found = json.data?.find((d) => d.name === domain);
      checks.push({
        name: "Resend domain",
        ok: found?.status === "verified",
        detail: found ? `status ${found.status}` : response.ok ? "not added in Resend" : `HTTP ${response.status}`,
      });
    } catch (error) {
      checks.push({ name: "Resend domain", ok: false, detail: (error as Error).message });
    }
  }
  return checks;
}

async function emailSend(to: string | undefined): Promise<Check[]> {
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return [{ name: "recipient", ok: false, detail: "give your own email address" }];
  if (process.env.EMAIL_PROVIDER !== "resend") return [{ name: "EMAIL_PROVIDER", ok: false, detail: "is not resend: nothing would be sent" }];
  const { sendEmail } = await import("@/server/email");
  try {
    const { id } = await sendEmail({
      to,
      subject: "Daftar email check",
      text: "This is a test message from Daftar's integration check. No action is needed.",
      html: "<p>This is a test message from Daftar's integration check. No action is needed.</p>",
    });
    return [{ name: "Send", ok: Boolean(id), detail: id ? `accepted by Resend, id ${id}: check the inbox and the spam folder` : "no id returned" }];
  } catch (error) {
    return [{ name: "Send", ok: false, detail: (error as Error).message }];
  }
}

async function main() {
  const [command, arg] = process.argv.slice(2);
  if (command === "sentry") print(await sentry());
  if (command === "email-dns") print(await emailDns(arg));
  if (command === "email-send") print(await emailSend(arg));
  console.log("usage: check:integrations -- sentry | email-dns <domain> | email-send <your-address>");
  process.exit(2);
}

void main();
