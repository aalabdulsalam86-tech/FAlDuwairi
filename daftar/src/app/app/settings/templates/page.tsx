import { requireBusiness } from "@/server/context";
import { env } from "@/server/env";
import { getTemplates } from "@/server/services/messages";
import { TemplatesEditor } from "../_components/templates-editor";

export default async function TemplatesSettingsPage() {
  const ctx = await requireBusiness("business.manage");
  const templates = await getTemplates(ctx);
  return (
    <TemplatesEditor
      templates={templates}
      businessName={ctx.business.name}
      orderPrefix={ctx.business.orderPrefix}
      currency={ctx.business.currency}
      year={new Date().getFullYear()}
      appUrl={env().NEXT_PUBLIC_APP_URL.replace(/\/+$/, "")}
    />
  );
}
