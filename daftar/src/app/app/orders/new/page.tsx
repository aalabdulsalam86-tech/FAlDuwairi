import type { Metadata } from "next";
import { randomUUID } from "node:crypto";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ArrowRight } from "lucide-react";
import { can, requireBusiness, tenantTx } from "@/server/context";
import { canSeeCosts, getOrder } from "@/server/services/orders";
import { getOrderFormData } from "@/server/services/order-form-data";
import { isUuid } from "@/server/db";
import { PageHeader } from "@/components/ui/page-header";
import { OrderForm } from "../_components/order-form";
import { blankOrderValues, valuesFromOrder } from "../_components/form-values";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("orders");
  return { title: t("form.newTitle") };
}

export default async function NewOrderPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await requireBusiness("orders.write");
  const sp = await searchParams;
  const t = await getTranslations("orders");
  const data = await getOrderFormData(ctx);
  const currency = ctx.business.currency;
  const requestId = randomUUID();
  let initial = blankOrderValues(data.today, requestId);
  let initialCustomer: { id: string; name: string; phone: string | null } | null = null;

  const from = typeof sp.from === "string" ? sp.from : null;
  if (from) {
    const source = await getOrder(ctx, from);
    if (source) {
      initial = valuesFromOrder(source, currency, { duplicate: true, today: data.today, requestId });
      if (source.customerId) initialCustomer = { id: source.customerId, name: source.customerName ?? "", phone: source.customerPhone };
    }
  }
  const customerId = typeof sp.customer === "string" && isUuid(sp.customer) ? sp.customer : null;
  if (customerId && !initialCustomer && can(ctx, "customers.read")) {
    const [c] = await tenantTx(ctx, (tx) =>
      tx<{ id: string; name: string; phone: string | null }[]>`
        select id, name, phone from app.customers where id = ${customerId} and business_id = ${ctx.business.id} and deleted_at is null`,
    );
    if (c) {
      initialCustomer = c;
      initial = { ...initial, customerId: c.id, customerName: c.name, customerPhone: c.phone ?? "" };
    }
  }

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title={from ? t("form.duplicateTitle") : t("form.newTitle")}
        back={
          <Link href="/app/orders" className="mb-1 inline-flex min-h-11 items-center gap-1 text-sm text-muted hover:text-foreground">
            <ArrowRight className="size-4 ltr:rotate-180" />
            {t("title")}
          </Link>
        }
      />
      <OrderForm
        mode="create"
        initial={initial}
        businessId={ctx.business.id}
        currency={currency}
        products={data.products}
        zones={data.zones}
        slots={data.slots}
        assignees={data.assignees}
        canSeeCosts={canSeeCosts(ctx)}
        canRecordPayment={can(ctx, "payments.write")}
        canCreateCustomers={can(ctx, "customers.write")}
        canManageBilling={can(ctx, "billing.manage")}
        initialCustomer={initialCustomer}
      />
    </div>
  );
}
