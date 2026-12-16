import "server-only";
import { AppError } from "@/server/errors";
import { can, tenantTx, type BusinessContext } from "@/server/context";
import { DEFAULT_TEMPLATES, TEMPLATE_KEYS, type TemplateKey } from "@/lib/whatsapp";
import { isUuid } from "@/server/db";
import { audit } from "./common";

export type TemplateSet = Record<TemplateKey, { ar: string; en: string }>;

/** Business templates: saved overrides on top of the defaults. */
export async function getTemplates(ctx: BusinessContext): Promise<TemplateSet> {
  const rows = await tenantTx(ctx, (tx) =>
    tx<{ key: TemplateKey; language: "ar" | "en"; body: string }[]>`
      select key, language, body from app.message_templates where business_id = ${ctx.business.id}`,
  );
  const out = structuredClone(DEFAULT_TEMPLATES) as TemplateSet;
  for (const r of rows) if (out[r.key]) out[r.key][r.language] = r.body;
  return out;
}

export async function saveTemplate(ctx: BusinessContext, key: string, language: string, body: string): Promise<void> {
  if (!can(ctx, "business.manage")) throw new AppError("forbidden");
  if (!(TEMPLATE_KEYS as readonly string[]).includes(key) || (language !== "ar" && language !== "en")) throw new AppError("validation");
  const text = body.trim();
  if (text.length < 1 || text.length > 2000) throw new AppError("validation");
  await tenantTx(ctx, async (tx) => {
    const isDefault = DEFAULT_TEMPLATES[key as TemplateKey][language] === text;
    if (isDefault) {
      await tx`delete from app.message_templates where business_id = ${ctx.business.id} and key = ${key} and language = ${language}`;
    } else {
      await tx`insert into app.message_templates (business_id, key, language, body) values (${ctx.business.id}, ${key}, ${language}, ${text})
        on conflict (business_id, key, language) do update set body = excluded.body, updated_at = now()`;
    }
    await audit(tx, ctx, "template.saved", null, null, { key, language });
  });
}

const COMMUNICATION_ACTIONS = ["link_opened", "copied", "shared"] as const;

/** Records that the merchant opened/copied a message. This never means the customer received it. */
export async function logCommunication(
  ctx: BusinessContext,
  orderId: string | null,
  templateKey: string,
  action: "link_opened" | "copied" | "shared",
): Promise<void> {
  if (orderId && !isUuid(orderId)) return;
  // The action comes from the browser: only known templates and actions are logged (SECURITY_REVIEW SR-13).
  if (!(TEMPLATE_KEYS as readonly string[]).includes(templateKey)) throw new AppError("validation");
  if (!(COMMUNICATION_ACTIONS as readonly string[]).includes(action)) throw new AppError("validation");
  await tenantTx(ctx, (tx) => tx`
    insert into app.communication_events (business_id, order_id, template_key, action, created_by)
    values (${ctx.business.id}, ${orderId}, ${templateKey}, ${action}, ${ctx.userId})`);
}
