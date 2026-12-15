import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ArrowRight } from "lucide-react";
import { can, requireBusiness } from "@/server/context";
import { listQuoteProducts } from "@/server/services/quotations";
import { businessToday } from "@/server/services/common";
import { PageHeader } from "@/components/ui/page-header";
import { addDaysIso } from "@/lib/finance/period";
import { QuotationForm } from "../_components/quotation-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("quotations.form");
  return { title: t("newTitle") };
}

export default async function NewQuotationPage() {
  const ctx = await requireBusiness("invoices.write");
  const t = await getTranslations("quotations");
  const products = await listQuoteProducts(ctx);
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title={t("form.newTitle")}
        back={
          <Link href="/app/quotations" className="mb-1 inline-flex min-h-11 items-center gap-1 text-sm text-muted hover:text-foreground">
            <ArrowRight className="size-4 ltr:rotate-180" />
            {t("detail.back")}
          </Link>
        }
      />
      <QuotationForm
        mode="create"
        currency={ctx.business.currency}
        products={products}
        canSearchCustomers={can(ctx, "customers.read")}
        initial={{
          customerId: "",
          customerName: "",
          customerPhone: "",
          validUntil: addDaysIso(businessToday(ctx), 7),
          notes: "",
          items: [{ productId: "", name: "", quantity: "1", unitPrice: "" }],
          discount: "",
          deliveryFee: "",
        }}
      />
    </div>
  );
}
