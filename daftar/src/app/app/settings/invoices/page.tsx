import { getTranslations } from "next-intl/server";
import { can, requireBusiness } from "@/server/context";
import { getBusinessSettings } from "@/server/services/settings";
import { FEATURE_MIN_PLAN, hasFeature } from "@/lib/entitlements";
import { InvoicesForm, type InvoicesFormValues } from "../_components/invoices-form";

export default async function InvoiceSettingsPage() {
  const ctx = await requireBusiness("business.manage");
  const { settings } = await getBusinessSettings(ctx);
  const tp = await getTranslations("statuses.plan");
  const initial: InvoicesFormValues = {
    invoicePrefix: settings.invoicePrefix,
    invoiceLanguage: settings.invoiceLanguage,
    invoiceTheme: settings.invoiceTheme,
    invoiceDueDays: String(settings.invoiceDueDays),
    showInvoiceQr: settings.showInvoiceQr,
    invoiceTerms: settings.invoiceTerms ?? "",
    invoiceFooter: settings.invoiceFooter ?? "",
    paymentInstructions: settings.paymentInstructions ?? "",
  };
  return (
    <InvoicesForm
      key={JSON.stringify(initial)}
      initial={initial}
      themesAllowed={hasFeature(ctx.entitlements, "invoice_themes")}
      themesPlan={tp(FEATURE_MIN_PLAN.invoice_themes)}
      canManageBilling={can(ctx, "billing.manage")}
    />
  );
}
