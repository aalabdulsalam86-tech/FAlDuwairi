import { useTranslations } from "next-intl";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import type { OrderStatus, PaymentStatus } from "@/lib/finance";

const ORDER_TONES: Record<OrderStatus, BadgeProps["tone"]> = {
  draft: "neutral",
  pending: "warning",
  confirmed: "info",
  preparing: "gold",
  ready: "primary",
  out_for_delivery: "info",
  completed: "success",
  cancelled: "neutral",
  returned: "danger",
};

const PAYMENT_TONES: Record<PaymentStatus, BadgeProps["tone"]> = {
  unpaid: "danger",
  partially_paid: "warning",
  paid: "success",
  partially_refunded: "gold",
  refunded: "neutral",
  overpaid: "info",
};

export function OrderStatusBadge({ status, className }: { status: OrderStatus; className?: string }) {
  const t = useTranslations("statuses.order");
  return (
    <Badge tone={ORDER_TONES[status]} className={className}>
      {t(status)}
    </Badge>
  );
}

export function PaymentStatusBadge({ status, className }: { status: PaymentStatus; className?: string }) {
  const t = useTranslations("statuses.payment");
  return (
    <Badge tone={PAYMENT_TONES[status]} className={className}>
      {t(status)}
    </Badge>
  );
}
