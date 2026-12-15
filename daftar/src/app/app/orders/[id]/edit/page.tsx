import type { Metadata } from "next";
import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ArrowRight } from "lucide-react";
import { can, requireBusiness } from "@/server/context";
import { canSeeCosts, getOrder } from "@/server/services/orders";
import { getOrderFormData } from "@/server/services/order-form-data";
import { EDITABLE_STATUSES } from "@/lib/validation/order";
import { PageHeader } from "@/components/ui/page-header";
import { OrderForm } from "../../_components/order-form";
import { valuesFromOrder } from "../../_components/form-values";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("orders");
  return { title: t("form.editTitle") };
}

export default async function EditOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireBusiness("orders.write");
  const order = await getOrder(ctx, id);
  if (!order) notFound();
  if (!(EDITABLE_STATUSES as readonly string[]).includes(order.status)) redirect(`/app/orders/${id}?locked=1`);
  const t = await getTranslations("orders");
  const data = await getOrderFormData(ctx);
  const initial = valuesFromOrder(order, ctx.business.currency, { duplicate: false, today: data.today, requestId: randomUUID() });
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title={t("form.editTitle")}
        description={<span className="num">{order.orderNumber}</span>}
        back={
          <Link href={`/app/orders/${id}`} className="mb-1 inline-flex min-h-11 items-center gap-1 text-sm text-muted hover:text-foreground">
            <ArrowRight className="size-4 ltr:rotate-180" />
            {t("detail.back")}
          </Link>
        }
      />
      <OrderForm
        mode="edit"
        orderId={id}
        initial={initial}
        businessId={ctx.business.id}
        currency={ctx.business.currency}
        products={data.products}
        zones={data.zones}
        slots={data.slots}
        assignees={data.assignees}
        canSeeCosts={canSeeCosts(ctx)}
        canRecordPayment={can(ctx, "payments.write")}
        canCreateCustomers={can(ctx, "customers.write")}
        canManageBilling={can(ctx, "billing.manage")}
        initialCustomer={order.customerId ? { id: order.customerId, name: order.customerName ?? "", phone: order.customerPhone } : null}
      />
    </div>
  );
}
