import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ArrowRight } from "lucide-react";
import { can, requireBusiness } from "@/server/context";
import { getQuotation, listQuoteProducts } from "@/server/services/quotations";
import { PageHeader } from "@/components/ui/page-header";
import { toDecimalString } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { EDITABLE_QUOTATION_STATUSES } from "@/lib/validation/quotation";
import { QuotationForm } from "../../_components/quotation-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("quotations.form");
  return { title: t("editTitle") };
}

export default async function EditQuotationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireBusiness("invoices.write");
  const quote = await getQuotation(ctx, id);
  if (!quote) notFound();
  const q = quote.row;
  if (!(EDITABLE_QUOTATION_STATUSES as readonly string[]).includes(q.status)) redirect(`/app/quotations/${id}`);
  const t = await getTranslations("quotations");
  const products = await listQuoteProducts(ctx);
  const currency = ctx.business.currency;
  const money = (minor: number) => (minor ? toDecimalString(minor, currency) : "");
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title={t("form.editTitle")}
        description={<span className="num">{q.quotationNumber}</span>}
        back={
          <Link href={`/app/quotations/${id}`} className="mb-1 inline-flex min-h-11 items-center gap-1 text-sm text-muted hover:text-foreground">
            <ArrowRight className="size-4 ltr:rotate-180" />
            <span className="num">{q.quotationNumber}</span>
          </Link>
        }
      />
      <QuotationForm
        mode="edit"
        quotationId={q.id}
        currency={currency}
        products={products}
        canSearchCustomers={can(ctx, "customers.read")}
        initial={{
          customerId: q.customerId ?? "",
          customerName: q.customerName ?? "",
          customerPhone: q.customerPhone ? formatPhone(q.customerPhone) : "",
          validUntil: q.validUntil ?? "",
          notes: q.notes ?? "",
          items: q.items.map((i) => ({
            productId: i.productId ?? "",
            name: i.name,
            quantity: String(i.quantity),
            unitPrice: toDecimalString(i.unitPriceMinor, currency),
          })),
          discount: money(q.discountMinor),
          deliveryFee: money(q.deliveryFeeMinor),
        }}
      />
    </div>
  );
}
