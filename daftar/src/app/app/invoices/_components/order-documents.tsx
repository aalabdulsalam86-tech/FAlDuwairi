import "server-only";
import { getTranslations } from "next-intl/server";
import { can, type BusinessContext } from "@/server/context";
import { LINK_PLACEHOLDER } from "@/lib/validation/invoice";
import { OrderDocumentActions } from "./order-document-actions";

/** Invoice and tracking-link buttons for the order detail page (server part: permissions and message text). */
export async function OrderDocuments({
  ctx,
  order,
  invoiceId,
}: {
  ctx: BusinessContext;
  order: {
    id: string;
    status: string;
    orderNumber: string;
    customerName: string | null;
    customerPhone: string | null;
    customerLanguage: "ar" | "en" | null;
  };
  invoiceId: string | null;
}) {
  const shareable = order.status !== "draft";
  const canIssue = can(ctx, "invoices.write") && shareable && order.status !== "cancelled";
  const canTrack = shareable && can(ctx, "orders.write") && can(ctx, "invoices.write");
  let tracking: { text: string; phone: string | null; timezone: string } | null = null;
  if (canTrack) {
    const lang = order.customerLanguage ?? ctx.business.locale;
    const tm = await getTranslations({ locale: lang, namespace: "invoices.whatsappText" });
    tracking = {
      text: tm("tracking", {
        name: order.customerName ?? tm("customerFallback"),
        number: order.orderNumber,
        link: LINK_PLACEHOLDER,
        business: ctx.business.name,
      }),
      phone: order.customerPhone,
      timezone: ctx.business.timezone,
    };
  }
  if (!canIssue && !canTrack && !(invoiceId && can(ctx, "invoices.read"))) return null;
  return (
    <OrderDocumentActions
      orderId={order.id}
      invoiceId={can(ctx, "invoices.read") ? invoiceId : null}
      canIssue={canIssue}
      tracking={tracking}
    />
  );
}
