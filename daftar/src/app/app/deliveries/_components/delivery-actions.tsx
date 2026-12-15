"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Check, Truck, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Field, Textarea } from "@/components/ui/input";
import type { OrderStatus } from "@/lib/finance";
import { changeStatusAction, deliveryFailedAction } from "@/app/app/orders/actions";

/**
 * Quick status buttons on a delivery or pickup card. `targets` comes from the server (statusTargets), so only
 * moves this user may make are shown; the server checks again when the action runs.
 */
export function DeliveryActions({
  orderId,
  orderNumber,
  fulfillment,
  status,
  targets,
  canReportFailure,
}: {
  orderId: string;
  orderNumber: string;
  fulfillment: "delivery" | "pickup";
  status: OrderStatus;
  targets: OrderStatus[];
  canReportFailure: boolean;
}) {
  const t = useTranslations("calendar.deliveries");
  const ts = useTranslations("statuses.order");
  const te = useTranslations("errors");
  const tc = useTranslations("common");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [failing, setFailing] = useState(false);
  const [reason, setReason] = useState("");

  const goOut = fulfillment === "delivery" && status !== "out_for_delivery" && targets.includes("out_for_delivery");
  const complete = targets.includes("completed");
  const fail = fulfillment === "delivery" && canReportFailure && (status === "ready" || status === "out_for_delivery");
  if (!goOut && !complete && !fail) return null;

  const move = (to: OrderStatus) =>
    start(async () => {
      try {
        const res = await changeStatusAction(orderId, to, null);
        if (!res.ok) return void toast.error(te(res.error));
        toast.success(t("statusChanged", { status: ts(to) }));
        router.refresh();
      } catch {
        toast.error(te("network"));
      }
    });

  return (
    <div className="flex flex-wrap gap-2">
      {goOut ? (
        <Button variant={status === "ready" ? "primary" : "outline"} onClick={() => move("out_for_delivery")} disabled={pending} className="flex-1 sm:flex-none">
          <Truck />
          {t("outForDelivery")}
        </Button>
      ) : null}
      {complete ? (
        <Button
          variant={status === "out_for_delivery" || fulfillment === "pickup" ? "primary" : "outline"}
          onClick={() => move("completed")}
          disabled={pending}
          className="flex-1 sm:flex-none"
        >
          <Check />
          {fulfillment === "pickup" ? t("pickedUp") : t("delivered")}
        </Button>
      ) : null}
      {fail ? (
        <Button variant="ghost" onClick={() => setFailing(true)} disabled={pending} aria-label={`${t("markFailed")} ${orderNumber}`}>
          <TriangleAlert />
          {t("markFailed")}
        </Button>
      ) : null}

      <ConfirmDialog
        open={failing}
        onOpenChange={(o) => {
          if (!o) setFailing(false);
        }}
        title={t("failedTitle")}
        description={t("failedDescription")}
        confirmLabel={t("markFailed")}
        cancelLabel={tc("back")}
        loading={pending}
        onConfirm={() => {
          if (reason.trim().length < 2) {
            toast.error(te("requiredField"));
            return;
          }
          start(async () => {
            try {
              const res = await deliveryFailedAction(orderId, reason.trim());
              if (!res.ok) return void toast.error(te(res.error));
              toast.success(t("failureSaved"));
              setFailing(false);
              setReason("");
              router.refresh();
            } catch {
              toast.error(te("network"));
            }
          });
        }}
      >
        <Field label={t("reason")} htmlFor={`failure-${orderId}`} className="mt-4">
          <Textarea
            id={`failure-${orderId}`}
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={300}
            placeholder={t("reasonPlaceholder")}
          />
        </Field>
      </ConfirmDialog>
    </div>
  );
}
